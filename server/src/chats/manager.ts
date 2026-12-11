import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PiChild, type RpcRecord } from "../rpc/child.ts";
import { ChatViewAssembler } from "./view.ts";
import type {
  ChatUpdate,
  ChatView,
  CustomUiScreen,
  ExtensionUiRequest,
  LiveChatSummary,
  PiCommand,
  SessionStats,
  TreeNode,
  UiImage,
} from "../shared/protocol.ts";
import { parseScopedModels, type ModelLike } from "../shared/models.ts";
import { parseAskEnvelope } from "../shared/ask-envelope.ts";

const BRIDGE_EXTENSION = fileURLToPath(new URL("../extensions/lounge-bridge.ts", import.meta.url));
const GUIDE_EXTENSION = fileURLToPath(new URL("../extensions/lounge-guide.ts", import.meta.url));
const EDITOR_SCRIPT = fileURLToPath(new URL("../extensions/lounge-editor.cjs", import.meta.url));

/** Where /lounge should point: explicit public URL, else the bind address. */
function publicLoungeUrl(): string {
  if (process.env.LOUNGE_PUBLIC_URL) return process.env.LOUNGE_PUBLIC_URL.replace(/\/$/, "");
  const host = process.env.LOUNGE_HOST && process.env.LOUNGE_HOST !== "0.0.0.0"
    ? process.env.LOUNGE_HOST
    : "127.0.0.1";
  return `http://${host}:${process.env.LOUNGE_PORT ?? 3000}`;
}

export interface ChatEvents {
  /** Broadcast an update to every attached client. */
  onUpdate: (chatId: string, update: ChatUpdate) => void;
  /** Full-state send to one client (open/reconnect). */
  onState: (view: ChatView) => void;
  /** Extension UI request forwarded to attached clients. */
  onExtensionUi: (chatId: string, request: ExtensionUiRequest) => void;
  /** A terminal-only extension UI captured by the bridge. */
  onCustomUi: (chatId: string, screen: CustomUiScreen) => void;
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
  /** Resolves once the child finished its initial get_state/switch_session. */
  ready: Promise<void>;
  /** Per-chat directory for the custom-UI bridge extension. */
  bridgeDir: string;
  bridgeTimer: NodeJS.Timeout | null;
  /** Ids of custom UIs that closed — ignore late re-renders. */
  closedCustomUi: Set<string>;
  /**
   * One-shot: fires when the child opens a dialog or terminal UI while a
   * prompt is pending (see `prompt`).
   */
  dialogHook: (() => void) | null;
  /** The slash command behind the pending prompt, e.g. "/imagerouter". */
  pendingCommand: string | null;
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
  /** Last model list seen from any live chat, for settings pickers. */
  private modelCache: Array<{ ref: string; label: string }> = [];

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

  private emitCustomUi(chatId: string, screen: CustomUiScreen): void {
    for (const l of this.listeners) l.onCustomUi(chatId, screen);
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
      sessionFile: c.view.meta.sessionFile,
    }));
  }

  get workspace(): string {
    return this.defaultWorkspace;
  }

  setDefaultWorkspace(ws: string): void {
    this.defaultWorkspace = ws;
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

  /**
     * Spawn a new live chat, optionally resuming a historical session file.
     *
     * New chats return an optimistic view immediately — pi's ~2s startup
     * happens in the background and patches meta when ready. Resume waits
     * for the transcript so history renders complete.
     */
  async create(opts: { cwd?: string; resumeFile?: string; chatId?: string } = {}): Promise<ChatView> {
    const chatId = opts.chatId ?? randomUUID();
    const cwd = opts.cwd ?? this.defaultWorkspace;
    const bridgeDir = mkdtempSync(join(tmpdir(), "lounge-bridge-"));
    const child = new PiChild(
      this.piBin,
      ["--extension", BRIDGE_EXTENSION, "--extension", GUIDE_EXTENSION],
      cwd,
      {
        onRecord: (record) => this.handleRecord(chatId, record),
        onExit: (code, signal) => {
          const c = this.chats.get(chatId);
          if (c) {
            c.view.meta.running = false;
            if (c.bridgeTimer) clearInterval(c.bridgeTimer);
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
      },
      {
        LOUNGE_BRIDGE_DIR: bridgeDir,
        VISUAL: EDITOR_SCRIPT,
        EDITOR: EDITOR_SCRIPT,
        // The guide extension injects its rendering section only for Lounge
        // children; PI_LOUNGE=1 is the explicit "you are in Pi Lounge" signal.
        PI_LOUNGE: "1",
        LOUNGE_PUBLIC_URL: publicLoungeUrl(),
      },
    );

    const chat: LiveChat = {
      chatId,
      cwd,
      child,
      view: new ChatViewAssembler(),
      extensionUi: [],
      streamTimer: null,
      lastStreamUpdate: 0,
      ready: Promise.resolve(),
      bridgeDir,
      bridgeTimer: null,
      closedCustomUi: new Set(),
      dialogHook: null,
      pendingCommand: null,
    };
    this.chats.set(chatId, chat);
    chat.bridgeTimer = setInterval(() => this.drainBridge(chatId), 150);

    // Initialize in the background: load state; resume historical session.
    chat.ready = (async () => {
      try {
        const state = await child.send({ type: "get_state" });
        chat.view.applyState(state);
        try {
          const data = await child.send({ type: "get_available_models" });
          this.cacheModels(data?.models ?? []);
        } catch {
          /* model list is a nicety — never block a chat on it */
        }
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
      // Push the learned meta (model, thinking, session file) to open clients.
      this.emitUpdate(chatId, { patch: { ...chat.view.meta } });
      this.emitListChanged();
    })();

    if (opts.resumeFile) await chat.ready;
    this.emitListChanged();
    const snap = this.snapshot(chatId)!;
    void this.refreshStats(chatId);
    return snap;
  }

  /**
   * Submit a prompt. Returns pi's disposition (`started` / `queued` /
   * `handled`) once the child answers.
   *
   * `onDialog` fires once when the child opens a dialog (select / confirm /
   * input / editor) or a captured terminal UI while this prompt is pending.
   * pi awaits an extension command's handler before it reports `handled`, so a
   * settings wizard that blocks on `ctx.ui.select` would otherwise hold the
   * acknowledgement until the user answers — which the composer would read
   * as a lost send. The first dialog is proof that pi accepted the command.
   * Ambient records (notify / setStatus / setWidget) do not count: those also
   * come from before_agent_start hooks of prompt-template runs, which pi has
   * not accepted yet at that point.
   */
  async prompt(
    chatId: string,
    message: string,
    images?: UiImage[],
    onDialog?: () => void,
  ): Promise<string | undefined> {
    const c = this.chats.get(chatId);
    if (!c) throw new Error("chat not found");
    await c.ready;
    c.dialogHook = onDialog ?? null;
    // Remember which command is asking so its dialogs can say so — the
    // request itself carries only the extension's title text.
    c.pendingCommand = /^\s*\/\S+/.test(message) ? message.trim().split(/\s+/)[0] : null;
    try {
      if (c.view.meta.running) {
        // Queue a steering message while the agent works (pi requires an explicit behavior).
        const res = await c.child.send({
          type: "prompt",
          message,
          images: images?.map((i) => ({ type: "image", data: i.data, mimeType: i.mimeType })),
          streamingBehavior: "steer",
        });
        return res?.disposition;
      }
      const res = await c.child.send({
        type: "prompt",
        message,
        images: images?.map((i) => ({ type: "image", data: i.data, mimeType: i.mimeType })),
      });
      return res?.disposition;
    } finally {
      c.dialogHook = null;
      c.pendingCommand = null;
    }
  }

  /** The child produced something the user must act on while a prompt is pending. */
  private signalDialog(c: LiveChat): void {
    const hook = c.dialogHook;
    c.dialogHook = null;
    hook?.();
  }

  /** Slash commands available in this chat (extension commands, templates, skills). */
  async commands(chatId: string): Promise<PiCommand[]> {
    const c = this.chats.get(chatId);
    if (!c) throw new Error("chat not found");
    await c.ready;
    const data = await c.child.send({ type: "get_commands" });
    return (data?.commands ?? []) as PiCommand[];
  }

  /** Manual compaction — pi emits the usual compaction events afterwards. */
  async compact(chatId: string, instructions?: string): Promise<void> {
    const c = this.chats.get(chatId);
    if (!c) throw new Error("chat not found");
    await c.ready;
    await c.child.send({
      type: "compact",
      ...(instructions ? { customInstructions: instructions } : {}),
    });
  }

  /** Take every pending steering message back into the composer. */
  async recallQueue(chatId: string): Promise<string[]> {
    const c = this.chats.get(chatId);
    if (!c) throw new Error("chat not found");
    await c.ready;
    const res = await c.child.send({ type: "clear_queue" });
    return Array.isArray(res?.steering) ? res.steering.map(String) : [];
  }

  async abort(chatId: string): Promise<string[]> {
    const c = this.chats.get(chatId);
    if (!c) throw new Error("chat not found");
    await c.ready;
    // Esc behavior per docs: clear queue first, then abort. The texts belong
    // back in the editor, not silently destroyed with the interrupted turn.
    let steering: string[] = [];
    try {
      const res = await c.child.send({ type: "clear_queue" });
      if (Array.isArray(res?.steering)) steering = res.steering.map(String);
    } catch {
      /* not streaming — fine */
    }
    await c.child.send({ type: "abort" });
    return steering;
  }

  async setModel(chatId: string, provider: string, modelId: string): Promise<void> {
    const c = this.chats.get(chatId);
    if (!c) throw new Error("chat not found");
    await c.ready;
    const model = await c.child.send({ type: "set_model", provider, modelId });
    c.view.meta.model = { id: model.id, name: model.name, provider: model.provider };
    this.emitUpdate(chatId, { patch: { model: c.view.meta.model } });
  }

  async setThinking(chatId: string, level: string): Promise<void> {
    const c = this.chats.get(chatId);
    if (!c) throw new Error("chat not found");
    await c.ready;
    await c.child.send({ type: "set_thinking_level", level });
    c.view.meta.thinkingLevel = level;
    this.emitUpdate(chatId, { patch: { thinkingLevel: level } });
  }

  async setSteeringMode(chatId: string, mode: string): Promise<void> {
    const c = this.chats.get(chatId);
    if (!c) throw new Error("chat not found");
    await c.ready;
    await c.child.send({ type: "set_steering_mode", mode });
    c.view.meta.steeringMode = mode;
    this.emitUpdate(chatId, { patch: { steeringMode: mode } });
  }

  async setAutoCompaction(chatId: string, enabled: boolean): Promise<void> {
    const c = this.chats.get(chatId);
    if (!c) throw new Error("chat not found");
    await c.ready;
    await c.child.send({ type: "set_auto_compaction", enabled });
    c.view.meta.autoCompaction = enabled;
    this.emitUpdate(chatId, { patch: { autoCompaction: enabled } });
  }

  /** Token/cost/context stats — refreshed after each settled turn. */
  async refreshStats(chatId: string): Promise<void> {
    const c = this.chats.get(chatId);
    if (!c || c.child.hasExited) return;
    await c.ready;
    try {
      const stats = (await c.child.send({ type: "get_session_stats" })) as SessionStats;
      c.view.meta.stats = stats;
      this.emitUpdate(chatId, { patch: { stats } });
    } catch {
      /* stats are a nicety — never break a chat over them */
    }
  }

  async tree(chatId: string): Promise<{ tree: TreeNode[]; leafId: string | null }> {
    const c = this.chats.get(chatId);
    if (!c) throw new Error("chat not found");
    await c.ready;
    const data = await c.child.send({ type: "get_tree" });
    return { tree: simplifyTree(data?.tree ?? []), leafId: data?.leafId ?? null };
  }

  async exportHtml(chatId: string): Promise<string> {
    const c = this.chats.get(chatId);
    if (!c) throw new Error("chat not found");
    await c.ready;
    const data = await c.child.send({ type: "export_html" });
    if (!data?.path) throw new Error("export failed");
    return data.path;
  }

  async availableModels(chatId: string): Promise<{ models: ModelLike[]; scopedModels: ModelLike[] }> {
    const c = this.chats.get(chatId);
    if (!c) throw new Error("chat not found");
    await c.ready;
    const data = await c.child.send({ type: "get_available_models" });
    const models = (data?.models ?? []) as ModelLike[];
    this.cacheModels(models);
    return { models, scopedModels: this.readScopedModels(chatId, models) };
  }

  /**
   * The bridge writes ctx.scopedModels on session start/model changes. Match
   * those entries back to the fresh catalogue so the picker never shows stale
   * metadata. No scope file (or an empty scope) means "all models".
   */
  private readScopedModels(chatId: string, available: ModelLike[]): ModelLike[] {
    const c = this.chats.get(chatId);
    if (!c) return [];
    let scoped: ModelLike[] = [];
    try {
      const raw = JSON.parse(readFileSync(join(c.bridgeDir, "scoped-models.json"), "utf8"));
      scoped = parseScopedModels(raw);
    } catch {
      return [];
    }
    if (scoped.length === 0) return [];
    const byKey = new Map(available.map((m) => [`${m.provider}/${m.id}`, m]));
    return scoped.map((m) => byKey.get(`${m.provider}/${m.id}`) ?? m);
  }

  /** Last model list seen from any live chat (empty until one has opened). */
  cachedModels(): Array<{ ref: string; label: string }> {
    return this.modelCache;
  }

  private cacheModels(models: any[]): void {
    this.modelCache = models
      .map((m) => ({ ref: `${m.provider}/${m.id}`, label: String(m.name ?? m.id) }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }

  async thinkingLevels(chatId: string): Promise<string[]> {
    const c = this.chats.get(chatId);
    if (!c) throw new Error("chat not found");
    await c.ready;
    const data = await c.child.send({ type: "get_available_thinking_levels" });
    return data?.levels ?? ["off"];
  }

  async rename(chatId: string, name: string): Promise<void> {
    const c = this.chats.get(chatId);
    if (!c) throw new Error("chat not found");
    await c.child.send({ type: "set_session_name", name });
    this.emitListChanged();
  }

  /**
   * Run pi-ete-titles' `/title` in a live chat. The extension generates (or
   * regenerates) the title and sets the session name; the resulting
   * `session_info_changed` event updates the view. Extension commands run
   * immediately even mid-turn, so no busy check is needed.
   */
  async runTitle(chatId: string): Promise<void> {
    const c = this.chats.get(chatId);
    if (!c) throw new Error("chat not found");
    await c.ready;
    await this.requireCommand(chatId, "title");
    await c.child.send({ type: "prompt", message: "/title" });
  }

  /** Set the per-chat auto-title override via pi-ete-titles' command. */
  async setTitleAuto(chatId: string, value: "on" | "off" | "inherit"): Promise<void> {
    const c = this.chats.get(chatId);
    if (!c) throw new Error("chat not found");
    await c.ready;
    await this.requireCommand(chatId, "title-settings");
    await c.child.send({ type: "prompt", message: `/title-settings chat ${value}` });
  }

  /**
   * Push sampler values into a live chat through pi-ete-sampler-enforcer's
   * own command, which updates its in-memory config and persists the file.
   */
  async applySampler(chatId: string, config: { topP: number; temperature: number }): Promise<void> {
    const c = this.chats.get(chatId);
    if (!c) throw new Error("chat not found");
    await c.ready;
    await this.requireCommand(chatId, "sampler");
    await c.child.send({
      type: "prompt",
      message: `/sampler top-p ${config.topP} temp ${config.temperature}`,
    });
  }

  /** Never send a slash command as a plain prompt when its extension is absent. */
  private async requireCommand(chatId: string, name: string): Promise<void> {
    const commands = await this.commands(chatId);
    if (!commands.some((command) => command.name === name)) {
      throw new Error(`/${name} is not available in this chat — is its extension installed?`);
    }
  }

  /** User messages available for branching, with their real entry ids. */
  async forkMessages(chatId: string): Promise<Array<{ entryId: string; text: string }>> {
    const c = this.chats.get(chatId);
    if (!c) throw new Error("chat not found");
    await c.ready;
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
    // Tell every attached client the card is retired — otherwise answered
    // questions linger and swallow clicks meant for the next question.
    this.emitUpdate(chatId, { uiDone: id });
    c.child.sendRaw({ type: "extension_ui_response", id, ...response });
  }

  async close(chatId: string): Promise<void> {
    const c = this.chats.get(chatId);
    if (!c) return;
    this.chats.delete(chatId);
    if (c.bridgeTimer) clearInterval(c.bridgeTimer);
    try {
      rmSync(c.bridgeDir, { recursive: true, force: true });
    } catch {
      /* best effort */
    }
    // Tell clients the chat is gone — otherwise the pane keeps a ghost
    // composer for a chat that no longer exists.
    this.emitEnded(chatId, "Chat closed");
    this.emitListChanged();
    await c.child.shutdown();
  }

  async shutdownAll(): Promise<void> {
    await Promise.all([...this.chats.keys()].map((id) => this.close(id)));
  }

  /** Forward a browser key press (or close) to a captured custom UI. */
  customUiInput(chatId: string, id: string, data?: string, close?: boolean): void {
    const c = this.chats.get(chatId);
    if (!c || !/^[a-zA-Z0-9-]+$/.test(id)) return;
    try {
      writeFileSync(
        join(c.bridgeDir, `${id}.input.json`),
        JSON.stringify(close ? { close: true } : { data: data ?? "" }),
      );
    } catch {
      /* bridge dir gone — chat is closing */
    }
  }

  /** Pick up screens/closed markers written by the bridge extension. */
  private drainBridge(chatId: string): void {
    const c = this.chats.get(chatId);
    if (!c) return;
    let files: string[];
    try {
      files = readdirSync(c.bridgeDir);
    } catch {
      return;
    }
    for (const f of files) {
      const full = join(c.bridgeDir, f);
      try {
        if (f.endsWith(".screen.json")) {
          const data = JSON.parse(readFileSync(full, "utf8"));
          rmSync(full, { force: true });
          const id = String(data.id);
          if (c.closedCustomUi.has(id)) continue;
          this.emitCustomUi(chatId, {
            id,
            lines: Array.isArray(data.lines) ? data.lines : undefined,
            width: typeof data.width === "number" ? data.width : undefined,
            error: data.error ? String(data.error) : undefined,
            title: data.title ? String(data.title) : undefined,
            readOnly: data.readOnly === true,
            ts: typeof data.ts === "number" ? data.ts : undefined,
          });
          this.signalDialog(c);
        } else if (f.endsWith(".closed.json")) {
          const data = JSON.parse(readFileSync(full, "utf8"));
          rmSync(full, { force: true });
          const id = String(data.id);
          c.closedCustomUi.add(id);
          this.emitCustomUi(chatId, { id, closed: true });
        }
      } catch {
        try {
          rmSync(full, { force: true });
        } catch {
          /* ignore */
        }
      }
    }
  }

  private handleRecord(chatId: string, record: RpcRecord): void {
    const c = this.chats.get(chatId);
    if (!c) return;

    if (record.type === "extension_ui_request") {
      const method = record.method as string;
      // pi-ete-ask packs a whole questionnaire into one select title. Turn it
      // into a structured request so the client renders one panel, not a
      // sequence of folded dialogs.
      if (method === "select") {
        const ask = parseAskEnvelope(record.title);
        if (ask) {
          const structured: ExtensionUiRequest = { ...record, method: "ask", ask };
          c.extensionUi.push(structured);
          this.emitExtensionUi(chatId, structured);
          return;
        }
      }
      if (["select", "confirm", "input", "editor"].includes(method)) {
        // The record is an extension_ui_request; name the required fields so the
        // dialog carries its id, method and the raising command on the wire.
        const dialog: ExtensionUiRequest = {
          ...record,
          id: String(record.id),
          method,
          ...(c.pendingCommand ? { command: c.pendingCommand } : {}),
        };
        c.extensionUi.push(dialog);
        this.emitExtensionUi(chatId, dialog);
        this.signalDialog(c);
      } else if (method === "setStatus") {
        // Transient status line (e.g. adaptive reasoning) — header, not transcript.
        const status = record.statusText ? String(record.statusText) : null;
        c.view.meta.status = status;
        this.emitUpdate(chatId, { patch: { status } });
      } else if (method === "notify") {
        const text = String(record.message ?? "");
        if (text) this.emitUpdate(chatId, c.view.appendNotice(text));
      } else if (method === "setWidget") {
        // Live widget lines (e.g. pi-ete-todo) belong above the composer,
        // not in the transcript. An omitted/empty line array clears the key.
        const key = String(record.widgetKey ?? "");
        if (key) {
          const widgets = { ...c.view.meta.widgets };
          const lines = Array.isArray(record.widgetLines)
            ? record.widgetLines.map((line: unknown) => String(line))
            : [];
          if (lines.length > 0) widgets[key] = lines;
          else delete widgets[key];
          c.view.meta.widgets = widgets;
          this.emitUpdate(chatId, { patch: { widgets } });
        }
      }
      // setTitle / set_editor_text: not meaningful for a chat surface.
      return;
    }

    const update = c.view.handleRecord(record);
    if (record.type === "agent_settled") {
      void this.refreshStats(chatId);
    }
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
    // A session name change (pi-ete-titles, /title, rename) must also refresh
    // the sidebar's live-row title, not just the open chat header.
    if (update.patch?.sessionName !== undefined) this.emitListChanged();
  }
}

/** Compact the pi session tree for the wire (ids, roles, previews). */
function simplifyTree(nodes: any[]): TreeNode[] {
  return (nodes ?? []).map((n) => {
    const e = n?.entry ?? {};
    const role: string | null = e.message?.role ?? null;
    let preview = "";
    if (e.type === "message" && e.message) {
      const c = e.message.content;
      if (typeof c === "string") preview = c;
      else if (Array.isArray(c)) {
        preview = c
          .filter((b: any) => b?.type === "text")
          .map((b: any) => b.text)
          .join(" ");
        if (!preview) {
          const tc = c.find((b: any) => b?.type === "toolCall");
          if (tc) preview = `→ ${tc.name}`;
          else if (c.some((b: any) => b?.type === "thinking")) preview = "(thinking)";
        }
      }
    } else if (e.type === "compaction") preview = "context compacted";
    else if (e.type === "branch_summary") preview = "branch summary";
    else if (e.type === "session_info") preview = e.name ? `named “${e.name}”` : "session info";
    else preview = e.type ?? "entry";
    return {
      id: String(e.id ?? ""),
      parentId: e.parentId ?? null,
      type: String(e.type ?? "entry"),
      role,
      preview: preview.replace(/\s+/g, " ").trim().slice(0, 140),
      timestamp: e.timestamp ?? null,
      children: simplifyTree(n?.children ?? []),
    };
  });
}

export function defaultWorkspace(): string {
  return process.env.LOUNGE_DEFAULT_WORKSPACE ?? join(homedir(), "Workspace");
}
