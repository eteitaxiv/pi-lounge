import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatView, StreamingPartial, UiBlock, UiMessage } from "../../../server/src/shared/protocol.ts";
import { answerBlockKey, answerBlockKeys } from "../../../server/src/shared/answer-first.ts";
import { Markdown } from "./Markdown.tsx";
import { NotesPill, Pill, ThinkingPill, ToolCallPill } from "./Pills.tsx";
import { useLounge } from "../store.ts";
import { wsSend } from "../ws.ts";
import { IconBranch, IconCopy, IconEdit } from "./icons.tsx";

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    useLounge.getState().toast("Copied to clipboard");
  } catch {
    useLounge.getState().toast("Copy failed");
  }
}

/** Inline editor for branching from a user message (pi fork → edit → resubmit). */
function BranchEditor({ chatId, original, onDone }: { chatId: string; original: string; onDone: () => void }) {
  const [text, setText] = useState(original);
  const [sending, setSending] = useState(false);

  const submit = () => {
    if (!text.trim() || sending) return;
    setSending(true);
    wsSend({ t: "branch", chatId, matchText: original, message: text });
    onDone();
  };

  return (
    <div className="msg-enter mt-2 w-full max-w-[85%] rounded-2xl border border-accent/40 bg-accent-soft p-3 shadow-soft">
      <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-accent">
        <IconBranch size={12} /> Branch from this message
      </div>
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
      <div className="mt-2 flex justify-end gap-2">
        <button onClick={onDone} className="rounded-lg px-3 py-1.5 text-[12px] text-muted hover:text-ink">
          Cancel
        </button>
        <button
          onClick={submit}
          disabled={sending}
          className="rounded-lg bg-accent px-3 py-1.5 text-[12px] font-semibold text-accent-ink disabled:opacity-50"
        >
          Branch & send
        </button>
      </div>
    </div>
  );
}

function UserMessage({
  msg,
  chatId,
  editing,
  onEdit,
}: {
  msg: Extract<UiMessage, { kind: "user" }>;
  chatId: string | null;
  editing: boolean;
  onEdit: () => void;
}) {
  return (
    <div className="group flex flex-col items-end msg-enter">
      <div className="flex max-w-[85%] items-start gap-2">
        <div className="flex shrink-0 gap-0.5 pt-1.5 opacity-0 transition-opacity group-hover:opacity-100">
          <button onClick={() => void copyText(msg.text)} className="icon-btn h-7 w-7" title="copy">
            <IconCopy size={13} />
          </button>
          {chatId && (
            <button onClick={onEdit} className="icon-btn h-7 w-7" title="edit — branches from here">
              <IconEdit size={13} />
            </button>
          )}
        </div>
        <div className="min-w-0 rounded-[18px] rounded-br-[6px] border border-accent/20 bg-accent-soft px-4 py-2.5 text-[15px] leading-relaxed text-ink">
          {msg.images.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-2">
              {msg.images.map((img, i) => (
                <img
                  key={i}
                  src={`data:${img.mimeType};base64,${img.data}`}
                  alt=""
                  className="max-h-44 rounded-xl border border-edge"
                />
              ))}
            </div>
          )}
          {msg.text && (
            <div className="user-prose">
              <Markdown text={msg.text} breaks />
            </div>
          )}
        </div>
      </div>
      {editing && chatId && <BranchEditor chatId={chatId} original={msg.text} onDone={onEdit} />}
    </div>
  );
}

function Avatar() {
  return (
    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-gradient-to-br from-accent to-accent-strong font-display text-[17px] font-semibold text-accent-ink shadow-soft">
      π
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
  answerKeys,
  onPrompt,
}: {
  msg: Extract<UiMessage, { kind: "assistant" }>;
  results: Map<string, UiMessage>;
  streaming?: boolean;
  answerKeys?: Set<string>;
  onPrompt?: (text: string) => void;
}) {
  if (streaming) return <StreamingAssistant blocks={msg.blocks} results={results} onPrompt={onPrompt} />;

  const blocks = msg.blocks;
  let lastToolIdx = -1;
  blocks.forEach((b, i) => {
    if (b.type === "toolCall") lastToolIdx = i;
  });
  // Answer-first: text after the final tool call is the answer. Everything
  // else — thinking (even with no tool call), working notes, tools — is
  // supporting material and collapses into pills.
  const isAnswer = (b: UiBlock, i: number) =>
    b.type === "text" && (answerKeys ? answerKeys.has(answerBlockKey(msg.id, i)) : i > lastToolIdx);
  const answerText = blocks
    .filter(isAnswer)
    .map((b) => (b as any).text)
    .join("\n\n");
  const earlier = blocks.filter((b, i) => !isAnswer(b, i));

  return (
    <div className="group flex gap-3.5 msg-enter">
      <Avatar />
      <div className="min-w-0 flex-1 pt-0.5">
        {earlier.length > 0 && (
          <div className="mb-1">
            {earlier.map((b, i) => (
              <BlockPill key={i} block={b} results={results} />
            ))}
          </div>
        )}
        {answerText ? (
          <div className="relative">
            <Markdown text={answerText} onPrompt={onPrompt} />
            <button
              onClick={() => void copyText(answerText)}
              className="icon-btn absolute -right-1 -top-1 h-7 w-7 opacity-0 transition-opacity group-hover:opacity-100"
              title="copy answer"
            >
              <IconCopy size={13} />
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Live view while the model is still writing. Unlike the settled answer-first
 * layout, every block renders in order and stays open: thinking streams as
 * thinking, prose streams as prose, tool calls show their running state.
 * The settled message then collapses into the answer-first grammar.
 */
function StreamingAssistant({
  blocks,
  results,
  onPrompt,
}: {
  blocks: UiBlock[];
  results: Map<string, UiMessage>;
  onPrompt?: (text: string) => void;
}) {
  return (
    <div className="group flex gap-3.5 msg-enter">
      <Avatar />
      <div className="min-w-0 flex-1 pt-0.5">
        {blocks.length === 0 && <WorkingIndicator />}
        {blocks.map((b, i) => {
          if (b.type === "thinking") return <LiveThinking key={i} thinking={b.thinking} redacted={b.redacted} />;
          if (b.type === "toolCall") return <ToolCallPill key={i} block={b} result={results.get(b.id)} />;
          if (b.type === "text") {
            return (
              <div key={i} className="caret">
                <Markdown text={b.text} streaming onPrompt={onPrompt} />
              </div>
            );
          }
          return null;
        })}
      </div>
    </div>
  );
}

function WorkingIndicator() {
  return (
    <span className="inline-flex items-center gap-2 pt-1 text-[13px] text-faint">
      <span className="h-1.5 w-1.5 rounded-full bg-accent dot-pulse" />
      working…
    </span>
  );
}

function LiveThinking({ thinking, redacted }: { thinking: string; redacted?: boolean }) {
  return (
    <div className="my-1.5 rounded-xl border border-edge bg-surface/70 px-3 py-2">
      <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-faint">
        <span className="h-1.5 w-1.5 rounded-full bg-accent dot-pulse" />
        {redacted ? "Thinking privately" : "Thinking"}
      </div>
      {!redacted && thinking && <LiveThinkingText text={thinking} />}
    </div>
  );
}

function LiveThinkingText({ text }: { text: string }) {
  const ref = useRef<HTMLPreElement>(null);
  // Follow the stream only while the reader is at the bottom. Scrolling up
  // to read pauses auto-follow, exactly like the main transcript.
  const stick = useRef(true);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onScroll = () => {
      stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [text]);

  return (
    <pre
      ref={ref}
      className="max-h-64 overflow-auto whitespace-pre-wrap font-mono text-[11.5px] leading-relaxed text-muted [overflow-wrap:anywhere]"
    >
      {text}
    </pre>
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
  const clean = msg.text.replace(/^[\s\p{P}\p{S}\p{M}]+/u, "");
  const label =
    msg.notice === "compaction"
      ? "Context compacted"
      : msg.notice === "branchSummary"
        ? "Branch summary"
        : (clean || msg.text).slice(0, 100);
  return (
    <div className="flex justify-center msg-enter">
      <Pill icon={icon} label={label} tone={msg.notice === "error" ? "error" : "quiet"}>
        {msg.text && (
          <pre className="whitespace-pre-wrap font-mono text-[11.5px] [overflow-wrap:anywhere]">
            {msg.text.slice(0, 3000)}
          </pre>
        )}
      </Pill>
    </div>
  );
}

/** Streaming partial — same pill grammar, live. */
export function StreamingMessage({
  partial,
  results,
  onPrompt,
}: {
  partial: StreamingPartial;
  results: Map<string, UiMessage>;
  onPrompt?: (text: string) => void;
}) {
  const fake = {
    kind: "assistant" as const,
    id: "streaming",
    blocks: partial.blocks,
    model: null,
    stopReason: partial.stopReason,
    usage: partial.usage,
    timestamp: partial.startedAt,
  };
  return <AssistantMessage msg={fake} results={results} streaming onPrompt={onPrompt} />;
}

/** Build toolCallId → toolResult lookup for one transcript. */
export function resultIndex(messages: UiMessage[]): Map<string, UiMessage> {
  const map = new Map<string, UiMessage>();
  for (const m of messages) if (m.kind === "toolResult") map.set(m.toolCallId, m);
  return map;
}

export function MessageList({ view, chatId }: { view: Pick<ChatView, "messages" | "streaming">; chatId?: string | null }) {
  const results = resultIndex(view.messages);
  const answerKeys = answerBlockKeys(view.messages);
  const sendPrompt = useCallback(
    (text: string) => {
      if (chatId) wsSend({ t: "prompt", chatId, message: text });
    },
    [chatId],
  );
  const onPrompt = chatId ? sendPrompt : undefined;
  const [editingId, setEditingId] = useState<string | null>(null);
  const matchedResults = new Set(
    view.messages.flatMap((m) =>
      m.kind === "assistant" ? m.blocks.filter((b) => b.type === "toolCall").map((b) => (b as any).id) : [],
    ),
  );
  return (
    <div className="mx-auto w-full max-w-3xl space-y-7 px-4 py-8 sm:px-6">
      {view.messages.map((m) => {
        switch (m.kind) {
          case "user":
            return (
              <UserMessage
                key={m.id}
                msg={m}
                chatId={chatId ?? null}
                editing={editingId === m.id}
                onEdit={() => setEditingId(editingId === m.id ? null : m.id)}
              />
            );
          case "assistant":
            return (
              <AssistantMessage
                key={m.id}
                msg={m}
                results={results}
                answerKeys={answerKeys}
                onPrompt={onPrompt}
              />
            );
          case "toolResult":
            return matchedResults.has(m.toolCallId) ? null : (
              <div key={m.id} className="pl-[46px]">
                <Pill icon={m.isError ? "✗" : "✓"} label={`${m.toolName} result`} tone={m.isError ? "error" : "quiet"}>
                  {m.text && (
                    <pre className="whitespace-pre-wrap font-mono text-[11.5px] [overflow-wrap:anywhere]">
                      {m.text.slice(0, 4000)}
                    </pre>
                  )}
                  {m.images.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {m.images.map((img, i) => (
                        <img key={i} src={`data:${img.mimeType};base64,${img.data}`} alt="" className="max-h-56 rounded-lg border border-edge" />
                      ))}
                    </div>
                  )}
                </Pill>
              </div>
            );
          case "notice":
            return <NoticeMessage key={m.id} msg={m} />;
          default:
            return null;
        }
      })}
      {view.streaming && <StreamingMessage partial={view.streaming} results={results} onPrompt={onPrompt} />}
    </div>
  );
}