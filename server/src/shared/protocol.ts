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
  | { kind: "toolResult"; id: string; toolCallId: string; toolName: string; text: string; isError: boolean; timestamp: number }
  | { kind: "notice"; id: string; notice: "compaction" | "branchSummary" | "info" | "error"; text: string; timestamp: number };

export interface StreamingPartial {
  blocks: UiBlock[];
  stopReason: string | null;
  usage: any | null;
  startedAt: number;
}

export interface ChatMeta {
  running: boolean;
  queue: { steering: number; followUp: number };
  toolRunning: { name: string; args: any } | null;
  model: { id: string; name: string } | null;
  thinkingLevel: string | null;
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

export interface ExtensionUiRequest {
  id: string;
  method: string;
  title?: string;
  message?: string;
  options?: string[];
  placeholder?: string;
  prefill?: string;
  notifyType?: string;
  [key: string]: any;
}

export interface LiveChatSummary {
  chatId: string;
  cwd: string;
  title: string | null;
  running: boolean;
  messageCount: number;
}

/** Incremental update pushed over the WebSocket. */
export interface ChatUpdate {
  append?: UiMessage;
  /** Replace the streaming partial (null = cleared). */
  streaming?: StreamingPartial | null;
  /** Patch a toolCall block's status inside a previously appended message. */
  toolStatus?: { messageId: string; toolCallId: string; status: "ok" | "error" };
  patch?: Partial<ChatMeta>;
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
}

// ---- WebSocket client → server ----
export type ClientMessage =
  | { t: "hello" }
  | { t: "open"; chatId: string }
  | { t: "new"; cwd?: string }
  | { t: "resume"; file: string }
  | { t: "prompt"; chatId: string; message: string; images?: UiImage[] }
  | { t: "abort"; chatId: string }
  | { t: "close"; chatId: string }
  | { t: "ui_response"; chatId: string; id: string; response: any }
  | { t: "models"; chatId: string }
  | { t: "thinking_levels"; chatId: string }
  | { t: "set_model"; chatId: string; provider: string; modelId: string }
  | { t: "set_thinking"; chatId: string; level: string }
  | { t: "rename"; chatId: string; name: string }
  | { t: "fork_messages"; chatId: string }
  | { t: "fork"; chatId: string; entryId: string }
  | { t: "branch"; chatId: string; matchText: string; message: string };

// ---- WebSocket server → client ----
export type ServerMessage =
  | { t: "snapshot"; chats: LiveChatSummary[] }
  | { t: "chat:state"; view: ChatView }
  | { t: "chat:update"; chatId: string } & ChatUpdate
  | { t: "chat:ui"; chatId: string; request: ExtensionUiRequest }
  | { t: "chat:ended"; chatId: string; reason: string }
  | { t: "models"; chatId: string; models: any[] }
  | { t: "thinking_levels"; chatId: string; levels: string[] }
  | { t: "fork_messages"; chatId: string; messages: { entryId: string; text: string }[] }
  | { t: "fork_result"; chatId: string; text: string | null; cancelled: boolean }
  | { t: "error"; message: string };
