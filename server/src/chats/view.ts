import type { ChatMeta, ChatUpdate, UiBlock, UiMessage } from "../shared/protocol.ts";
import type { RpcRecord } from "../rpc/child.ts";

let seq = 0;
const nextId = () => `m-${++seq}`;

function textFromContent(content: any): { text: string; images: any[] } {
  if (typeof content === "string") return { text: content, images: [] };
  if (!Array.isArray(content)) return { text: "", images: [] };
  let text = "";
  const images: any[] = [];
  for (const b of content) {
    if (b.type === "text") text += b.text;
    else if (b.type === "image") images.push({ data: b.data, mimeType: b.mimeType });
  }
  return { text, images };
}

function blocksFromAssistantContent(content: any): UiBlock[] {
  if (!Array.isArray(content)) return [];
  const blocks: UiBlock[] = [];
  for (const b of content) {
    if (b.type === "text") blocks.push({ type: "text", text: b.text });
    else if (b.type === "thinking") blocks.push({ type: "thinking", thinking: b.thinking, redacted: b.redacted });
    else if (b.type === "toolCall") blocks.push({ type: "toolCall", id: b.id, name: b.name, args: b.arguments, status: "running" });
  }
  return blocks;
}

/**
 * Assembles a renderable ChatView from the pi session-event stream
 * (see docs/json.md for event shapes and streaming reconstruction).
 *
 * Pure state machine: feed it records, read `meta`/`messages`/`streaming`,
 * and collect the ChatUpdate each record produced (if any).
 */
export class ChatViewAssembler {
  meta: ChatMeta = {
    running: false,
    queue: { steering: [] },
    toolRunning: null,
    status: null,
    widgets: {},
    model: null,
    thinkingLevel: null,
    steeringMode: null,
    autoCompaction: null,
    stats: null,
    title: null,
    sessionFile: null,
    sessionName: null,
    error: null,
  };
  messages: UiMessage[] = [];
  streaming: { blocks: UiBlock[]; stopReason: any; usage: any; startedAt: number } | null = null;
  /** id of the last assistant message we appended, for toolCall status patching */
  private lastAssistantId: string | null = null;
  /** True between agent_start and agent_settled — allows lazy stream recovery. */
  private inTurn = false;

  get messageCount(): number {
    return this.messages.length;
  }

  /** Feed one protocol record; returns the update to broadcast, or null. */
  handleRecord(record: RpcRecord): ChatUpdate | null {
    switch (record.type) {
      case "agent_start":
        this.inTurn = true;
        this.meta.running = true;
        return { patch: { running: true } };
      case "agent_settled": {
        this.inTurn = false;
        this.meta.running = false;
        this.meta.toolRunning = null;
        this.meta.status = null;
        // An aborted/failed turn may never emit message_end — never leave a
        // half-rendered streaming partial stuck on screen.
        const hadStreaming = this.streaming !== null;
        this.streaming = null;
        return {
          patch: { running: false, toolRunning: null, status: null },
          ...(hadStreaming ? { streaming: null } : {}),
        };
      }
      case "queue_update":
        // Lounge deliberately exposes steering only. pi supplies the complete
        // current array, so reconnects and later edits never append duplicates.
        this.meta.queue = {
          steering: Array.isArray(record.steering) ? record.steering.map(String) : [],
        };
        return { patch: { queue: this.meta.queue } };
      case "session_info_changed":
        this.meta.sessionName = record.name ?? null;
        if (record.name) this.meta.title = record.name;
        return { patch: { sessionName: this.meta.sessionName, title: this.meta.title } };
      case "thinking_level_changed":
        this.meta.thinkingLevel = record.level;
        return { patch: { thinkingLevel: record.level } };
      case "message_start": {
        const msg = record.message;
        if (msg?.role === "assistant") {
          this.streaming = { blocks: [], stopReason: "pending", usage: null, startedAt: Date.now() };
          return { streaming: this.streaming };
        }
        return null;
      }
      case "message_update":
        return this.handleMessageUpdate(record);
      case "message_end":
        return this.handleMessageEnd(record);
      case "tool_execution_start":
        this.meta.toolRunning = { name: record.toolName, args: record.args };
        return { patch: { toolRunning: this.meta.toolRunning } };
      case "tool_execution_end":
        this.meta.toolRunning = null;
        return { patch: { toolRunning: null } };
      case "compaction_end": {
        const msg: UiMessage = {
          kind: "notice",
          id: nextId(),
          notice: "compaction",
          text: record.result?.summary ? String(record.result.summary) : "Context compacted",
          timestamp: Date.now(),
        };
        this.messages.push(msg);
        return { append: msg };
      }
      case "extension_error": {
        const msg: UiMessage = {
          kind: "notice",
          id: nextId(),
          notice: "error",
          text: `Extension error (${record.event}): ${record.error}`,
          timestamp: Date.now(),
        };
        this.messages.push(msg);
        return { append: msg };
      }
      default:
        return null;
    }
  }

  private handleMessageUpdate(record: RpcRecord): ChatUpdate | null {
    // Recover if a message_start was missed (e.g. a client attached mid-turn
    // to a child that was already streaming). Never resurrect a stream after
    // the turn has settled.
    if (!this.streaming) {
      if (!this.inTurn) return null;
      this.streaming = { blocks: [], stopReason: "pending", usage: null, startedAt: Date.now() };
    }
    const ev = record.assistantMessageEvent;
    if (!ev) return null;
    const idx: number = ev.contentIndex ?? 0;
    const blocks = this.streaming.blocks;
    switch (ev.type) {
      case "text_start":
        blocks[idx] = { type: "text", text: "" };
        break;
      case "text_delta":
        if (!blocks[idx]) blocks[idx] = { type: "text", text: "" };
        if (blocks[idx].type === "text") blocks[idx].text += ev.delta;
        break;
      case "text_end":
        blocks[idx] = { type: "text", text: ev.content };
        break;
      case "thinking_start":
        blocks[idx] = { type: "thinking", thinking: "" };
        break;
      case "thinking_delta":
        if (!blocks[idx]) blocks[idx] = { type: "thinking", thinking: "" };
        if (blocks[idx].type === "thinking") blocks[idx].thinking += ev.delta;
        break;
      case "thinking_end":
        blocks[idx] = { type: "thinking", thinking: ev.content };
        break;
      case "toolcall_start":
        blocks[idx] = { type: "toolCall", id: ev.id, name: ev.toolName, args: {}, status: "running" };
        break;
      case "toolcall_delta": {
        if (!blocks[idx] || blocks[idx].type !== "toolCall") break;
        try {
          blocks[idx].args = JSON.parse(ev.delta);
        } catch {
          /* partial JSON — keep last good parse */
        }
        break;
      }
      case "toolcall_end":
        blocks[idx] = {
          type: "toolCall",
          id: ev.toolCall.id,
          name: ev.toolCall.name,
          args: ev.toolCall.arguments,
          status: "running",
        };
        break;
      default:
        return null;
    }
    if (record.usage) this.streaming.usage = record.usage;
    return { streaming: { ...this.streaming, blocks: blocks.map((b) => ({ ...b })) } };
  }

  private handleMessageEnd(record: RpcRecord): ChatUpdate | null {
    const msg = record.message;
    if (!msg) return null;
    switch (msg.role) {
      case "user": {
        const { text, images } = textFromContent(msg.content);
        const m: UiMessage = { kind: "user", id: nextId(), text, images, timestamp: msg.timestamp ?? Date.now() };
        this.messages.push(m);
        if (!this.meta.title && text) this.meta.title = text.slice(0, 60);
        return { append: m, patch: this.meta.title ? { title: this.meta.title } : undefined };
      }
      case "assistant": {
        const m: UiMessage = {
          kind: "assistant",
          id: nextId(),
          blocks: blocksFromAssistantContent(msg.content),
          model: msg.model ?? null,
          stopReason: msg.stopReason ?? null,
          usage: msg.usage ?? null,
          timestamp: msg.timestamp ?? Date.now(),
        };
        this.messages.push(m);
        this.lastAssistantId = m.id;
        this.streaming = null;
        return { streaming: null, append: m };
      }
      case "toolResult": {
        const { text, images } = textFromContent(msg.content);
        const m: UiMessage = {
          kind: "toolResult",
          id: nextId(),
          toolCallId: msg.toolCallId,
          toolName: msg.toolName,
          text,
          images,
          isError: !!msg.isError,
          timestamp: msg.timestamp ?? Date.now(),
        };
        this.messages.push(m);
        // Patch the matching toolCall block's status in the last assistant message.
        const patch = this.patchToolStatus(msg.toolCallId, msg.isError ? "error" : "ok");
        return patch ? { append: m, toolStatus: patch } : { append: m };
      }
      case "bashExecution": {
        const m: UiMessage = {
          kind: "notice",
          id: nextId(),
          notice: "info",
          text: `Ran \`${msg.command}\``,
          timestamp: msg.timestamp ?? Date.now(),
        };
        this.messages.push(m);
        return { append: m };
      }
      default:
        return null;
    }
  }

  /** Find the toolCall block for toolCallId in the last assistant message. */
  private patchToolStatus(toolCallId: string, status: "ok" | "error"): ChatUpdate["toolStatus"] | null {
    if (!this.lastAssistantId) return null;
    for (const m of this.messages) {
      if (m.id !== this.lastAssistantId || m.kind !== "assistant") continue;
      for (const b of m.blocks) {
        if (b.type === "toolCall" && b.id === toolCallId) {
          b.status = status;
          return { messageId: m.id, toolCallId, status };
        }
      }
    }
    return null;
  }

  /** Apply meta learned from get_state / get_messages (used on resume/init). */
  applyState(state: any): void {
    if (state?.model) {
      this.meta.model = { id: state.model.id, name: state.model.name, provider: state.model.provider };
    }
    if (state?.thinkingLevel) this.meta.thinkingLevel = state.thinkingLevel;
    if (state?.steeringMode) this.meta.steeringMode = state.steeringMode;
    if (typeof state?.autoCompactionEnabled === "boolean") this.meta.autoCompaction = state.autoCompactionEnabled;
    if (state?.sessionFile) this.meta.sessionFile = state.sessionFile;
    if (state?.sessionName) {
      this.meta.sessionName = state.sessionName;
      this.meta.title = state.sessionName;
    }
    if (typeof state?.isStreaming === "boolean") {
      this.meta.running = state.isStreaming;
      // Resuming a session that is already mid-turn: allow lazy stream
      // recovery for the updates that follow.
      if (state.isStreaming) this.inTurn = true;
    }
  }

  /** Append a display-only notice (extension notify/status/widget). */
  appendNotice(text: string, notice: "compaction" | "branchSummary" | "info" | "error" = "info"): ChatUpdate {
    const msg: UiMessage = { kind: "notice", id: nextId(), notice, text, timestamp: Date.now() };
    this.messages.push(msg);
    return { append: msg };
  }

  /** Wipe the transcript (used before re-seeding after a branch switch). */
  reset(): void {
    this.messages = [];
    this.streaming = null;
    this.lastAssistantId = null;
  }

  /** Seed messages from a historical session (AgentMessage[] from get_messages). */
  seedFromAgentMessages(messages: any[]): void {
    for (const msg of messages) {
      // Reuse the message_end path by synthesizing a record.
      this.handleMessageEnd({ type: "message_end", message: msg });
    }
  }
}
