import type { ChatRef } from "./reference.ts";

export type { ChatRef };

/**
 * Shared wire/UI types between the Lounge server and the web client.
 * The web app imports this file directly — keep it dependency-free.
 */

export interface UiImage {
  data: string; // base64
  mimeType: string;
}

export type UiBlock =
  | { type: "text"; text: string }
  | { type: "thinking"; thinking: string; redacted?: boolean }
  | { type: "toolCall"; id: string; name: string; args: any; status: "running" | "ok" | "error" };

export type UiMessage =
  | { kind: "user"; id: string; text: string; images: UiImage[]; timestamp: number }
  | {
      kind: "assistant";
      id: string;
      blocks: UiBlock[];
      model: string | null;
      stopReason: string | null;
      usage: any | null;
      timestamp: number;
    }
  | {
      kind: "toolResult";
      id: string;
      toolCallId: string;
      toolName: string;
      text: string;
      images: UiImage[];
      isError: boolean;
      timestamp: number;
    }
  | { kind: "notice"; id: string; notice: "compaction" | "branchSummary" | "info" | "error"; text: string; timestamp: number };

export interface StreamingPartial {
  blocks: UiBlock[];
  stopReason: string | null;
  usage: any | null;
  startedAt: number;
}

export interface SessionStats {
  userMessages: number;
  assistantMessages: number;
  toolCalls: number;
  toolResults: number;
  totalMessages: number;
  tokens: { input: number; output: number; cacheRead: number; cacheWrite: number; total: number };
  cost: number;
  contextUsage?: { tokens: number | null; contextWindow: number; percent: number | null };
}

export interface ChatMeta {
  running: boolean;
  /** Full pending steering text, supplied by pi's queue_update events. */
  queue: { steering: string[] };
  toolRunning: { name: string; args: any } | null;
  /** Transient extension status line (setStatus) — not transcript. */
  status: string | null;
  /** Live extension widget lines (setWidget), keyed by widget key. */
  widgets: Record<string, string[]>;
  model: { id: string; name: string; provider: string } | null;
  thinkingLevel: string | null;
  steeringMode: string | null;
  autoCompaction: boolean | null;
  stats: SessionStats | null;
  title: string | null;
  sessionFile: string | null;
  sessionName: string | null;
  error: string | null;
}

/** Full serializable state of a live chat — sent on open/reconnect. */
export interface ChatView extends ChatMeta {
  chatId: string;
  cwd: string;
  messages: UiMessage[];
  streaming: StreamingPartial | null;
  extensionUi: ExtensionUiRequest[];
}

export interface AskOption {
  label: string;
  description: string;
  preview?: string;
}

export interface AskQuestion {
  header: string;
  question: string;
  options: AskOption[];
  multiSelect?: boolean;
}

export interface AskQuestionnaire {
  questions: AskQuestion[];
}

export interface AskAnswer {
  questionIndex: number;
  question: string;
  kind: "option" | "custom" | "multi";
  answer: string | null;
  selected?: string[];
  preview?: string;
}

export interface ExtensionUiRequest {
  id: string;
  method: string;
  title?: string;
  message?: string;
  options?: string[];
  placeholder?: string;
  prefill?: string;
  notifyType?: string;
  /** Structured pi-ete-ask questionnaire (method "ask"). */
  ask?: AskQuestionnaire;
  /** The slash command whose handler raised this dialog, e.g. "/imagerouter". */
  command?: string;
  [key: string]: any;
}

export interface LiveChatSummary {
  chatId: string;
  cwd: string;
  title: string | null;
  running: boolean;
  messageCount: number;
  sessionFile: string | null;
}

/** Incremental update pushed over the WebSocket. */
export interface ChatUpdate {
  append?: UiMessage;
  /** Replace the streaming partial (null = cleared). */
  streaming?: StreamingPartial | null;
  /** Patch a toolCall block's status inside a previously appended message. */
  toolStatus?: { messageId: string; toolCallId: string; status: "ok" | "error" };
  patch?: Partial<ChatMeta>;
  /** Extension dialog answered/dismissed — remove it from the client. */
  uiDone?: string;
  removed?: string; // message id removed (e.g. queue cleared)
}

export interface SessionSummary {
  id: string;
  file: string;
  cwd: string;
  timestamp: number; // ms, from header
  mtime: number;
  size: number;
  title: string | null;
  messageCount: number;
  pinned: boolean;
}

export interface SystemFile {
  path: string;
  content: string;
  exists: boolean;
}

export interface VariablesFile {
  path: string;
  content: string;
  values: Record<string, string>;
  error: string | null;
}

export interface ClockInfo {
  enabled: boolean;
  values: Record<string, string>;
}

export interface PlaceholderUse {
  key: string;
  defined: boolean;
}

export interface MemoryItem {
  id: string;
  content: string;
  source: string | null;
  timestamp: string | null;
  importance: number | null;
  scope: string | null;
  tier: "working" | "episodic" | "legacy";
  recallCount?: number;
  lastRecalled?: string | null;
  memoryType?: string | null;
  veracity?: string | null;
  pinned?: boolean;
}

export interface MemoryStats {
  working: number;
  episodic: number;
  legacy: number;
  triples: number;
  dbPath: string;
}

export interface RecallHit {
  id?: string;
  content?: string;
  score?: number;
  timestamp?: string;
  tier?: string;
  scope?: string;
  importance?: number;
  source?: string;
  entity_match?: boolean;
}

export interface UiPrefs {
  notesOpen: boolean;
  thinkingOpen: boolean;
  toolsOpen: boolean;
}

// ---- pi-ete-titles (session titles) ----
export interface TitlesConfig {
  /** Generate a title automatically once a session has content and no name. */
  auto: boolean;
  /** "provider/model-id", or null to use the session's current model. */
  model: string | null;
}

export interface TitleOverride {
  /** When absent, the global default applies ("inherit"). */
  auto?: boolean;
}

// ---- pi-ete-adaptive-reasoning (per-prompt thinking levels) ----
export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
export type AdaptiveScope = "first" | "all";
export type DecisionSourceType = "current" | "classifier" | "chat";

export interface DecisionSource {
  type: DecisionSourceType;
  /** Required for classifier and fixed chat sources. */
  provider?: string;
  /** Required for classifier and fixed chat sources. */
  model?: string;
  /** Server-side only; never sent to the browser. */
  apiKey?: string;
  /** Optional request-time endpoint override. */
  baseUrl?: string;
}

export interface AdaptiveReasoningConfig {
  version: 1;
  enabled: boolean;
  scope: AdaptiveScope;
  targetLevels: ThinkingLevel[];
  protectedLevels: ThinkingLevel[];
  source: DecisionSource;
  chatReasoning: ThinkingLevel;
  timeoutMs: number;
  maxPromptChars: number;
}

export interface AdaptiveReasoningSettings {
  /** Source carries no apiKey over the wire. */
  config: AdaptiveReasoningConfig;
  path: string;
  defaults: AdaptiveReasoningConfig;
  levels: ThinkingLevel[];
  models: Array<{ ref: string; label: string }>;
  apiKeySet: boolean;
  apiKeyMasked: string;
}

// ---- pi-ete-sampler-enforcer (temperature / top_p) ----
export interface SamplerConfig {
  topP: number;
  temperature: number;
}

export interface SamplerSettings {
  config: SamplerConfig;
  path: string;
  defaults: SamplerConfig;
  /** Live chats the values were pushed into on the last save. */
  appliedToLive?: number;
}

// ---- pi-ete-specialists (file-driven subagents) ----
export interface SpecialistInfo {
  /** Basename inside the agents directory. */
  file: string;
  path: string;
  name: string;
  description: string;
  tools: string[] | null;
  model: string | null;
  thinking: string | null;
  outputMaxBytes: number;
  promptBytes: number;
  valid: boolean;
  error: string | null;
}

export interface SpecialistDocument {
  file: string;
  path: string;
  content: string;
  data: Record<string, string>;
  body: string;
  parsed: boolean;
}

export interface SpecialistInput {
  /** Existing basename when editing; omit to create `<name>.md`. */
  file?: string;
  name: string;
  description: string;
  /** Comma-separated tool allowlist; empty inherits the parent's tools. */
  tools?: string;
  model?: string;
  thinking?: string;
  outputMaxBytes?: number;
  body: string;
  /** Allow replacing an existing `<name>.md` on create. */
  overwrite?: boolean;
}

export interface TitlesSettings {
  config: TitlesConfig;
  /** Where the global config lives (for display). */
  path: string;
  /** Active chat's session file, when one was requested and known. */
  sessionFile: string | null;
  /** Active chat's per-session override, when any. */
  override: TitleOverride | null;
  /** Effective auto-title for the active chat (override ?? global). */
  effectiveAuto: boolean;
  /** Models available from any live chat's registry (empty when none). */
  models: Array<{ ref: string; label: string }>;
}

/** A slash command discovered by pi (extension command, prompt template, skill). */
export interface PiCommand {
  name: string;
  description?: string;
  source: "extension" | "prompt" | "skill" | string;
  sourceInfo?: {
    path?: string;
    source?: string;
    scope?: string;
    origin?: string;
    baseDir?: string;
  };
}

export interface SkillInfo {
  name: string;
  description: string;
  filePath: string;
  baseDir: string;
  scope: string;
  source: string;
  disableModelInvocation: boolean;
}

/** One parsed YAML frontmatter entry, in file order. */
export type SkillFrontmatterValue = string | string[] | Record<string, string>;

export interface SkillFrontmatterEntry {
  key: string;
  value: SkillFrontmatterValue;
}

/** A skill's SKILL.md split into frontmatter metadata and markdown body. */
export interface SkillDocument {
  filePath: string;
  content: string;
  body: string;
  frontmatter: SkillFrontmatterEntry[] | null;
}

export interface CustomUiScreen {
  id: string;
  lines?: string[];
  width?: number;
  error?: string;
  closed?: boolean;
  title?: string;
  readOnly?: boolean;
  ts?: number;
}

export interface SearchHit {
  file: string;
  cwd: string;
  title: string | null;
  mtime: number;
  role: "user" | "assistant" | "title";
  snippet: string;
}

// ---- Knowledge Studio ----
export interface KnowledgeFile {
  rel: string;
  words: number;
  title: string | null;
}
export interface KnowledgeTree {
  files: KnowledgeFile[];
  totalFiles: number;
  totalWords: number;
  limit: number;
}
export interface KnowledgeSearchHit {
  rel: string;
  line: number;
  text: string;
}

// ---- Schedules ----
export interface ScheduleSummary {
  id: string;
  name: string;
  description?: string;
  cron?: string;
  calendar: string;
  cwd: string;
  model?: string;
  thinking?: string;
  enabled: boolean;
  nextRun: string | null;
  lastRun: string | null;
  lastResult: "success" | "failed" | "running" | "unknown";
  active: boolean;
}

// ---- Session tree ----
export interface TreeNode {
  id: string;
  parentId: string | null;
  type: string;
  role: string | null;
  preview: string;
  timestamp: string | null;
  children: TreeNode[];
}

// ---- WebSocket client → server ----
export type ClientMessage =
  | { t: "hello" }
  | { t: "open"; chatId: string }
  | { t: "new"; cwd?: string; chatId?: string }
  | { t: "resume"; file: string }
  | { t: "prompt"; chatId: string; message: string; images?: UiImage[]; requestId?: string }
  | { t: "abort"; chatId: string; requestId?: string }
  | { t: "recall_queue"; chatId: string; requestId?: string }
  | { t: "close"; chatId: string }
  | { t: "ui_response"; chatId: string; id: string; response: any }
  | { t: "models"; chatId: string }
  | { t: "thinking_levels"; chatId: string }
  | { t: "set_model"; chatId: string; provider: string; modelId: string }
  | { t: "set_thinking"; chatId: string; level: string }
  | { t: "set_steering_mode"; chatId: string; mode: string }
  | { t: "set_auto_compaction"; chatId: string; enabled: boolean }
  | { t: "stats"; chatId: string }
  | { t: "tree"; chatId: string }
  | { t: "export_html"; chatId: string }
  | { t: "rename"; chatId: string; name: string }
  | { t: "fork_messages"; chatId: string }
  | { t: "fork"; chatId: string; entryId: string }
  | { t: "branch"; chatId: string; matchText: string; message: string }
  | { t: "commands"; chatId: string }
  | { t: "compact"; chatId: string; instructions?: string }
  | { t: "title"; chatId: string }
  | { t: "title_session"; file: string }
  | { t: "custom_ui_input"; chatId: string; id: string; data?: string; close?: boolean };

// ---- WebSocket server → client ----
export type ServerMessage =
  | { t: "snapshot"; chats: LiveChatSummary[] }
  | { t: "chat:state"; view: ChatView }
  | { t: "chat:update"; chatId: string } & ChatUpdate
  | { t: "chat:ui"; chatId: string; request: ExtensionUiRequest }
  | { t: "chat:ended"; chatId: string; reason: string }
  | { t: "chat:missing"; chatId: string }
  | { t: "models"; chatId: string; models: any[]; scopedModels: any[] }
  | { t: "thinking_levels"; chatId: string; levels: string[] }
  | { t: "tree"; chatId: string; tree: TreeNode[]; leafId: string | null }
  | { t: "export_html"; chatId: string; path: string }
  | { t: "fork_messages"; chatId: string; messages: { entryId: string; text: string }[] }
  | { t: "fork_result"; chatId: string; text: string | null; cancelled: boolean }
  | { t: "commands"; chatId: string; commands: PiCommand[] }
  | { t: "command_handled"; chatId: string; command: string }
  | { t: "prompt_accepted"; chatId: string; requestId: string; disposition?: string }
  | { t: "queue_recalled"; chatId: string; requestId: string; steering: string[] }
  | { t: "abort_done"; chatId: string; requestId: string; steering: string[] }
  | { t: "request_error"; requestId: string; message: string }
  | { t: "custom_ui"; chatId: string; screen: CustomUiScreen }
  | { t: "error"; message: string };
