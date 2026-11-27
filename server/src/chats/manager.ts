import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { PiChild, type RpcRecord } from "../rpc/child.ts";
import { ChatViewAssembler } from "./view.ts";
import type { ChatUpdate, ChatView, ExtensionUiRequest, LiveChatSummary, UiImage } from "../shared/protocol.ts";

export interface ChatEvents {
  /** Broadcast an update to every attached client. */
  onUpdate: (chatId: string, update: ChatUpdate) => void;
  /** Full-state send to one client (open/reconnect). */
  onState: (view: ChatView) => void;
  /** Extension UI request forwarded to attached clients. */
  onExtensionUi: (chatId: string, request: ExtensionUiRequest) => void;
  /** Child exited / chat ended. */
  onEnded: (chatId: string, reason: string) => void;
  /** Live chat list changed (created/removed). */
  onListChanged: () => void;
}

interface LiveChat {
  chatId: string;
  cwd: string;
  child: PiChild;
  view: ChatViewAssembler;
  extensionUi: ExtensionUiRequest[];
  /** Coalesced streaming broadcast state */
  streamTimer: NodeJS.Timeout | null;
  lastStreamUpdate: number;
}

/**
 * Owns all live chats: one server-owned `pi --mode rpc` child each.
 * Closing the browser changes nothing here — children keep running and
 * their transcripts keep assembling; reconnecting replays full state.
 */
export class ChatManager {
  private chats = new Map<string, LiveChat>();
  private listeners = new Set<ChatEvents>();
  private piBin: string;
  private defaultWorkspace: string;

  constructor(piBin: string, defaultWorkspace: string) {
    this.piBin = piBin;
    this.defaultWorkspace = defaultWorkspace;
  }

  addListener(l: ChatEvents): void {
    this.listeners.add(l);
  }

  removeListener(l: ChatEvents): void {
    this.listeners.delete(l);
  }

  private emitUpdate(chatId: string, update: ChatUpdate): void {
    for (const l of this.listeners) l.onUpdate(chatId, update);
  }

  private emitExtensionUi(chatId: string, request: ExtensionUiRequest): void {
    for (const l of this.listeners) l.onExtensionUi(chatId, request);
  }

  private emitEnded(chatId: string, reason: string): void {
    for (const l of this.listeners) l.onEnded(chatId, reason);
  }

  private emitListChanged(): void {
    for (const l of this.listeners) l.onListChanged();
  }

  private emitState(view: ChatView): void {
    for (const l of this.listeners) l.onState(view);
  }

  list(): LiveChatSummary[] {
    return [...this.chats.values()].map((c) => ({
      chatId: c.chatId,
      cwd: c.cwd,
      title: c.view.meta.title,
      running: c.view.meta.running,
      messageCount: c.view.messageCount,
    }));
  }

  get(chatId: string): LiveChat | undefined {
    return this.chats.get(chatId);
  }

  /** Build the full serializable view for open/reconnect. */
  snapshot(chatId: string): ChatView | null {
    const c = this.chats.get(chatId);
    if (!c) return null;
    return {
      chatId: c.chatId,
      cwd: c.cwd,
      messages: c.view.messages,
      streaming: c.view.streaming,
      extensionUi: c.extensionUi,
      ...c.view.meta,
    };
  }

  /** Spawn a new live chat, optionally resuming a historical session file. */
  async create(opts: { cwd?: string; resumeFile?: string } = {}): Promise<ChatView> {
    const chatId = randomUUID();
    const cwd = opts.cwd ?? this.defaultWorkspace;
    const child = new PiChild(this.piBin, [], cwd, {
      onRecord: (record) => this.handleRecord(chatId, record),
      onExit: (code, signal) => {
        const c = this.chats.get(chatId);
        if (c) {
          c.view.meta.running = false;
          this.chats.delete(chatId);
          this.emitEnded(chatId, `pi exited (code=${code} signal=${signal})`);
          this.emitListChanged();
        }
      },
      onError: (err) => {
        const c = this.chats.get(chatId);
        if (c) {
          c.view.meta.error = err.message;
          this.emitUpdate(chatId, { patch: { error: err.message } });
        }
      },
      onStderr: (line) => {
        // Diagnostics only — never protocol. Keep last line as error hint on failure.
        const c = this.chats.get(chatId);
        if (c && /error|fatal/i.test(line)) c.view.meta.error = line.slice(0, 300);
      },
    });

    const chat: LiveChat = { chatId, cwd, child, view: new ChatViewAssembler(), extensionUi: [], streamTimer: null, lastStreamUpdate: 0 };
    this.chats.set(chatId, chat);

    // Initialize: load state; resume historical session if requested.
    try {
      const state = await child.send({ type: "get_state" });
      chat.view.applyState(state);
      if (opts.resumeFile) {
        await child.send({ type: "switch_session", sessionPath: opts.resumeFile });
        const after = await child.send({ type: "get_state" });
        chat.view.applyState(after);
        const msgs = await child.send({ type: "get_messages" });
        chat.view.seedFromAgentMessages(msgs?.messages ?? []);
      }
    } catch (err: any) {
      chat.view.meta.error = `Failed to initialize chat: ${err.message}`;
    }

    this.emitListChanged();
    const snap = this.snapshot(chatId)!;
    return snap;
  }

  async prompt(chatId: string, message: string, images?: UiImage[]): Promise<void> {
    const c = this.chats.get(chatId);
    if (!c) throw new Error("chat not found");
    if (c.view.meta.running) {
      // Queue a steering message while the agent works (pi requires an explicit behavior).
      await c.child.send({
        type: "prompt",
        message,
        images: images?.map((i) => ({ type: "image", data: i.data, mimeType: i.mimeType })),
        streamingBehavior: "steer",
      });
    } else {
      await c.child.send({
        type: "prompt",
        message,
        images: images?.map((i) => ({ type: "image", data: i.data, mimeType: i.mimeType })),
      });
    }
  }

  async abort(chatId: string): Promise<void> {
    const c = this.chats.get(chatId);
    if (!c) throw new Error("chat not found");
    // Esc behavior per docs: clear queue first, then abort.
    try {
      await c.child.send({ type: "clear_queue" });
    } catch {
      /* not streaming — fine */
    }
    await c.child.send({ type: "abort" });
  }

  async setModel(chatId: string, provider: string, modelId: string): Promise<void> {
    const c = this.chats.get(chatId);
    if (!c) throw new Error("chat not found");
    const model = await c.child.send({ type: "set_model", provider, modelId });
    c.view.meta.model = { id: model.id, name: model.name };
    this.emitUpdate(chatId, { patch: { model: c.view.meta.model } });
  }

  async setThinking(chatId: string, level: string): Promise<void> {
    const c = this.chats.get(chatId);
    if (!c) throw new Error("chat not found");
    await c.child.send({ type: "set_thinking_level", level });
    c.view.meta.thinkingLevel = level;
    this.emitUpdate(chatId, { patch: { thinkingLevel: level } });
  }

  async availableModels(chatId: string): Promise<any[]> {
    const c = this.chats.get(chatId);
    if (!c) throw new Error("chat not found");
    const data = await c.child.send({ type: "get_available_models" });
    return data?.models ?? [];
  }

  async thinkingLevels(chatId: string): Promise<string[]> {
    const c = this.chats.get(chatId);
    if (!c) throw new Error("chat not found");
    const data = await c.child.send({ type: "get_available_thinking_levels" });
    return data?.levels ?? ["off"];
  }

  async rename(chatId: string, name: string): Promise<void> {
    const c = this.chats.get(chatId);
    if (!c) throw new Error("chat not found");
    await c.child.send({ type: "set_session_name", name });
    this.emitListChanged();
  }

  /** User messages available for branching, with their real entry ids. */
  async forkMessages(chatId: string): Promise<Array<{ entryId: string; text: string }>> {
    const c = this.chats.get(chatId);
    if (!c) throw new Error("chat not found");
    const data = await c.child.send({ type: "get_fork_messages" });
    return data?.messages ?? [];
  }

  /** Fork from a user message, then re-sync the transcript to the new branch. */
  async fork(chatId: string, entryId: string): Promise<{ text: string | null; cancelled: boolean }> {
    const c = this.chats.get(chatId);
    if (!c) throw new Error("chat not found");
    const res = await c.child.send({ type: "fork", entryId });
    if (res?.cancelled) return { text: null, cancelled: true };
    await this.resync(chatId);
    return { text: res?.text ?? null, cancelled: false };
  }

  /**
   * Full edit-a-message flow, atomic on the server: find the entry by its
   * text, fork from it, re-sync, then prompt with the edited text. Doing this
   * client-side races (the resync state re-renders the UI mid-flow).
   */
  async branch(chatId: string, matchText: string, message: string): Promise<void> {
    const forks = await this.forkMessages(chatId);
    const hit = [...forks].reverse().find((m) => m.text === matchText);
    if (!hit) throw new Error("could not find the message to branch from");
    const res = await this.fork(chatId, hit.entryId);
    if (res.cancelled) throw new Error("branch cancelled");
    await this.prompt(chatId, message);
  }

  /** Rebuild the view from pi's message list (after branch switches). */
  async resync(chatId: string): Promise<void> {
    const c = this.chats.get(chatId);
    if (!c) throw new Error("chat not found");
    const msgs = await c.child.send({ type: "get_messages" });
    c.view.reset();
    c.view.seedFromAgentMessages(msgs?.messages ?? []);
    const state = await c.child.send({ type: "get_state" });
    c.view.applyState(state);
    this.emitState(this.snapshot(chatId)!);
    this.emitListChanged();
  }

  respondExtensionUi(chatId: string, id: string, response: any): void {
    const c = this.chats.get(chatId);
    if (!c) return;
    c.extensionUi = c.extensionUi.filter((r) => r.id !== id);
    c.child.sendRaw({ type: "extension_ui_response", id, ...response });
  }

  async close(chatId: string): Promise<void> {
    const c = this.chats.get(chatId);
    if (!c) return;
    this.chats.delete(chatId);
    this.emitListChanged();
    await c.child.shutdown();
  }

  async shutdownAll(): Promise<void> {
    await Promise.all([...this.chats.keys()].map((id) => this.close(id)));
  }

  private handleRecord(chatId: string, record: RpcRecord): void {
    const c = this.chats.get(chatId);
    if (!c) return;

    if (record.type === "extension_ui_request") {
      const method = record.method as string;
      if (["select", "confirm", "input", "editor"].includes(method)) {
        c.extensionUi.push(record);
        this.emitExtensionUi(chatId, record);
      } else {
        // Fire-and-forget (notify/setStatus/setWidget/setTitle/set_editor_text)
        // → surface as a notice message so it lands in the transcript.
        const text =
          method === "notify"
            ? `🔔 ${record.message ?? ""}`
            : method === "setStatus"
              ? `ℹ️ ${record.statusText ?? ""}`
              : method === "setWidget"
                ? (record.widgetLines ?? []).join("\n")
                : null;
        if (text) {
          const upd = c.view.handleRecord({
            type: "message_end",
            message: { role: "user", content: text, timestamp: Date.now() },
          });
          // Display-only: we don't want notify text in the transcript as a user msg.
          if (upd?.append) {
            upd.append = { kind: "notice", id: upd.append.id, notice: "info", text, timestamp: Date.now() };
          }
          if (upd) this.emitUpdate(chatId, upd);
        }
      }
      return;
    }

    const update = c.view.handleRecord(record);
    if (!update) return;

    // Throttle streaming updates (~12/s is plenty for the eye).
    if (update.streaming !== undefined && update.streaming !== null) {
      const now = Date.now();
      if (now - c.lastStreamUpdate < 80) {
        if (!c.streamTimer) {
          c.streamTimer = setTimeout(() => {
            c.streamTimer = null;
            if (c.view.streaming) {
              this.emitUpdate(chatId, {
                streaming: { ...c.view.streaming, blocks: c.view.streaming.blocks.map((b) => ({ ...b })) },
              });
            }
          }, 80);
        }
        return;
      }
      c.lastStreamUpdate = now;
    }

    this.emitUpdate(chatId, update);
  }
}

export function defaultWorkspace(): string {
  return process.env.LOUNGE_DEFAULT_WORKSPACE ?? join(homedir(), "Workspace");
}
