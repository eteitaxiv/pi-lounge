import type { ChatView, StreamingPartial, UiBlock, UiMessage } from "../../../server/src/shared/protocol.ts";
import { Markdown } from "./Markdown.tsx";
import { NotesPill, Pill, ThinkingPill, ToolCallPill } from "./Pills.tsx";

function UserMessage({ msg }: { msg: Extract<UiMessage, { kind: "user" }> }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[85%] rounded-2xl rounded-br-md border border-edge bg-surface2 px-4 py-2.5 text-[15px] leading-relaxed">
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
    <div className="min-w-0">
      {earlier.map((b, i) => (
        <BlockPill key={i} block={b} results={results} />
      ))}
      {answerText ? (
        <div className={streaming ? "caret" : ""}>
          <Markdown text={answerText} />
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

export function MessageList({ view }: { view: Pick<ChatView, "messages" | "streaming"> }) {
  const results = resultIndex(view.messages);
  const matchedResults = new Set(
    view.messages.flatMap((m) => (m.kind === "assistant" ? m.blocks.filter((b) => b.type === "toolCall").map((b) => (b as any).id) : [])),
  );
  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 px-4 py-6">
      {view.messages.map((m) => {
        switch (m.kind) {
          case "user":
            return <UserMessage key={m.id} msg={m} />;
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
