import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ChatView, StreamingPartial, UiBlock, UiMessage } from "../../../server/src/shared/protocol.ts";
import { answerBlockKey, answerBlockKeys } from "../../../server/src/shared/answer-first.ts";
import { Markdown } from "./Markdown.tsx";
import { NotesPill, Pill, ThinkingPill, ToolCallPill } from "./Pills.tsx";
import { useLounge } from "../store.ts";
import { wsSend } from "../ws.ts";
import { useEnterSends } from "../inputModality.ts";
import { IconBranch, IconCopy, IconEdit } from "./icons.tsx";
import {
  getReading,
  isPreserved,
  noteProgrammaticScroll,
  patchReading,
  readingKey,
} from "../reading.ts";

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
  const enterSends = useEnterSends();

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
          if (enterSends && e.key === "Enter" && !e.shiftKey) {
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
        <div className="touch-visible flex shrink-0 gap-0.5 pt-1.5 opacity-0 transition-opacity group-hover:opacity-100">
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
  chatId = null,
  ordinal = null,
}: {
  msg: Extract<UiMessage, { kind: "assistant" }>;
  results: Map<string, UiMessage>;
  streaming?: boolean;
  answerKeys?: Set<string>;
  onPrompt?: (text: string) => void;
  chatId?: string | null;
  /** This message's position among assistant messages — stable across the
   * streaming → settled transition, unlike the server's generated id. */
  ordinal?: number | null;
}) {
  if (streaming) {
    return (
      <StreamingAssistant
        blocks={msg.blocks}
        results={results}
        onPrompt={onPrompt}
        chatId={chatId}
        ordinal={ordinal}
      />
    );
  }
  const keyFor = (blockIndex: number) =>
    chatId && ordinal != null ? readingKey(chatId, ordinal, blockIndex) : undefined;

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
  const earlier = blocks
    .map((block, index) => ({ block, index }))
    .filter(({ block, index }) => !isAnswer(block, index));
  // A preserved reasoning panel must not ride the entrance animation: its
  // whole point is that the settled tree appears in exactly the same place.
  const preservesReading = earlier.some(({ block, index }) => {
    if (block.type !== "thinking") return false;
    const key = keyFor(index);
    return !!key && isPreserved(key);
  });

  return (
    <div className={`group flex gap-3.5 ${preservesReading ? "" : "msg-enter"}`}>
      <Avatar />
      <div className="min-w-0 flex-1 pt-0.5">
        {earlier.length > 0 && (
          <div className="mb-1">
            {earlier.map(({ block, index }) => (
              <BlockPill key={index} block={block} results={results} stateKey={keyFor(index)} />
            ))}
          </div>
        )}
        {answerText ? (
          <div className="relative">
            <Markdown text={answerText} onPrompt={onPrompt} />
            <button
              onClick={() => void copyText(answerText)}
              className="icon-btn absolute -right-1 -top-1 h-7 w-7 opacity-0 transition-opacity group-hover:opacity-100 max-[899px]:relative max-[899px]:right-auto max-[899px]:top-auto max-[899px]:mt-1 max-[899px]:opacity-100"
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
  chatId,
  ordinal,
}: {
  blocks: UiBlock[];
  results: Map<string, UiMessage>;
  onPrompt?: (text: string) => void;
  chatId: string | null;
  ordinal: number | null;
}) {
  const keyFor = (blockIndex: number) =>
    chatId && ordinal != null ? readingKey(chatId, ordinal, blockIndex) : undefined;
  return (
    <div className="group flex gap-3.5 msg-enter">
      <Avatar />
      <div className="min-w-0 flex-1 pt-0.5">
        {blocks.length === 0 && <WorkingIndicator />}
        {blocks.map((b, i) => {
          if (b.type === "thinking") {
            return <LiveThinking key={i} thinking={b.thinking} redacted={b.redacted} stateKey={keyFor(i)} />;
          }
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

function LiveThinking({
  thinking,
  redacted,
  done = false,
  stateKey,
}: {
  thinking: string;
  redacted?: boolean;
  done?: boolean;
  stateKey?: string;
}) {
  return (
    <div
      data-thinking-key={stateKey}
      className="my-1.5 rounded-xl border border-edge bg-surface/70 px-3 py-2"
    >
      <div
        className={`mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] ${
          done ? "text-muted" : "text-faint"
        }`}
      >
        <span className={`h-1.5 w-1.5 rounded-full ${done ? "bg-sage" : "bg-accent dot-pulse"}`} />
        {redacted ? "Thinking privately" : "Thinking"}
      </div>
      {!redacted && thinking && <LiveThinkingText text={thinking} done={done} stateKey={stateKey} />}
    </div>
  );
}

function LiveThinkingText({
  text,
  done,
  stateKey,
}: {
  text: string;
  done: boolean;
  stateKey?: string;
}) {
  const ref = useRef<HTMLPreElement>(null);
  // Follow the stream only while the reader is at the bottom. Scrolling up
  // to read pauses auto-follow, exactly like the main transcript.
  const stick = useRef(true);

  // Measure from the <pre>'s own ref: a child layout effect can run before
  // the parent host element's ref is attached, so a parent ref is null here.
  const panelEl = useCallback(
    () => ref.current?.closest("[data-thinking-key]") as HTMLElement | null,
    [],
  );

  const saveAnchor = useCallback(() => {
    if (!stateKey) return;
    const entry = getReading(stateKey);
    // Don't create bookkeeping for panels nobody is reading.
    if (!entry || (!entry.reading && !entry.preserved)) return;
    const root = panelEl();
    if (!root) return;
    patchReading(stateKey, { anchorTop: root.getBoundingClientRect().top });
  }, [stateKey, panelEl]);

  // A preserved panel is a fresh mount (the settled answer-first tree), so
  // put its scroll back and compensate the outer scroller before paint. The
  // reader sees the same line in the same place; only the header changed.
  useLayoutEffect(() => {
    if (!stateKey) return;
    const entry = getReading(stateKey);
    if (!entry?.preserved) return;
    const el = ref.current;
    if (el) {
      el.scrollTop = entry.scrollTop;
      stick.current = false;
    }
    const root = panelEl();
    const scroller = ref.current?.closest("[data-scroll-area]") as HTMLElement | null;
    if (root && scroller && Number.isFinite(entry.anchorTop)) {
      const delta = root.getBoundingClientRect().top - entry.anchorTop;
      if (Math.abs(delta) > 1) {
        noteProgrammaticScroll();
        scroller.scrollTop += delta;
      }
    }
  }, [stateKey, panelEl]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onScroll = () => {
      const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
      stick.current = atBottom;
      if (!stateKey) return;
      const root = panelEl();
      const anchorTop = root ? root.getBoundingClientRect().top : 0;
      if (done) {
        // Once preserved, the panel stays; scrolling to its end only
        // releases the outer-scroll lock.
        patchReading(stateKey, { reading: !atBottom, scrollTop: el.scrollTop, anchorTop });
      } else if (atBottom) {
        patchReading(stateKey, { reading: false, preserved: false, scrollTop: el.scrollTop, anchorTop });
      } else {
        patchReading(stateKey, { reading: true, preserved: true, scrollTop: el.scrollTop, anchorTop });
      }
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [stateKey, done, panelEl]);

  useEffect(() => {
    const el = ref.current;
    if (el && stick.current && !done) el.scrollTop = el.scrollHeight;
    saveAnchor();
  }, [text, done, saveAnchor]);

  // The outer transcript may move the panel while the reader is in it;
  // keep the anchor current so the settle compensation is exact.
  useEffect(() => {
    if (!stateKey) return;
    const scroller = ref.current?.closest("[data-scroll-area]") as HTMLElement | null;
    if (!scroller) return;
    const onOuterScroll = () => saveAnchor();
    scroller.addEventListener("scroll", onOuterScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onOuterScroll);
  }, [stateKey, saveAnchor]);

  return (
    <pre
      ref={ref}
      style={{ overflowAnchor: "none" }}
      className="max-h-64 overflow-auto whitespace-pre-wrap font-mono text-[11.5px] leading-relaxed text-muted [overflow-wrap:anywhere]"
    >
      {text}
    </pre>
  );
}

function BlockPill({
  block,
  results,
  stateKey,
}: {
  block: UiBlock;
  results: Map<string, UiMessage>;
  stateKey?: string;
}) {
  if (block.type === "thinking") {
    if (stateKey && isPreserved(stateKey)) {
      return (
        <LiveThinking thinking={block.thinking} redacted={block.redacted} done stateKey={stateKey} />
      );
    }
    return <ThinkingPill thinking={block.thinking} redacted={block.redacted} />;
  }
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
  chatId = null,
  ordinal = null,
}: {
  partial: StreamingPartial;
  results: Map<string, UiMessage>;
  onPrompt?: (text: string) => void;
  chatId?: string | null;
  ordinal?: number | null;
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
  return (
    <AssistantMessage
      msg={fake}
      results={results}
      streaming
      onPrompt={onPrompt}
      chatId={chatId}
      ordinal={ordinal}
    />
  );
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
  // Stable identity for reasoning panels across the streaming → settled
  // handoff: the streaming partial is the next assistant message, so its
  // ordinal is the number of assistant messages already in the transcript.
  const ordinals = new Map<string, number>();
  let assistantCount = 0;
  for (const m of view.messages) {
    if (m.kind === "assistant") ordinals.set(m.id, assistantCount++);
  }
  const streamingOrdinal = assistantCount;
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
                chatId={chatId}
                ordinal={ordinals.get(m.id) ?? null}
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
      {view.streaming && (
        <StreamingMessage
          partial={view.streaming}
          results={results}
          onPrompt={onPrompt}
          chatId={chatId}
          ordinal={streamingOrdinal}
        />
      )}
    </div>
  );
}
