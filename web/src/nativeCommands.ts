import type { UiMessage } from "../../server/src/shared/protocol.ts";
import { answerBlockKey, answerBlockKeys } from "../../server/src/shared/answer-first.ts";
import { useLounge } from "./store.ts";
import { startNewChat, wsSend } from "./ws.ts";

/**
 * Lounge-native slash commands. pi's `get_commands` only reports extension
 * commands, prompt templates and skills; pi-web additionally ships built-ins
 * like /compact and /name. These are ours — executed client-side (or via a
 * Lounge RPC), never sent to pi as prompt text.
 */
export interface NativeCommandDef {
  name: string;
  description: string;
  usage?: string;
  takesArgs?: boolean;
}

export const NATIVE_COMMANDS: NativeCommandDef[] = [
  { name: "new", description: "Start a new chat in the default workspace" },
  {
    name: "compact",
    description: "Compact the conversation context",
    usage: "/compact [instructions]",
    takesArgs: true,
  },
  { name: "name", description: "Rename this chat", usage: "/name <name>", takesArgs: true },
  { name: "session", description: "Show message, token and context stats" },
  { name: "copy", description: "Copy the last assistant answer" },
  { name: "export", description: "Export this chat as standalone HTML" },
];

/** Parse a composer line into a native command, or null if it isn't one. */
export function parseNativeCommand(text: string): { name: string; args: string } | null {
  const m = /^\/(\S+)(?:\s+([\s\S]*))?$/.exec(text.trim());
  if (!m) return null;
  const name = m[1].toLowerCase();
  const def = NATIVE_COMMANDS.find((c) => c.name === name);
  if (!def) return null;
  const args = (m[2] ?? "").trim();
  // No-arg commands must match exactly — "/new york is big" is a prompt,
  // not the /new command.
  if (!def.takesArgs && args) return null;
  return { name, args };
}

/** Last rendered assistant answer in a transcript (for /copy). */
export function lastAssistantText(messages: UiMessage[]): string | null {
  const answerKeys = answerBlockKeys(messages);
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.kind !== "assistant") continue;
    const text = m.blocks
      .flatMap((block, index) =>
        block.type === "text" && answerKeys.has(answerBlockKey(m.id, index)) ? [block.text] : [],
      )
      .join("\n\n")
      .trim();
    if (text) return text;
  }
  // An aborted turn may have no classified answer; still copy its last prose.
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.kind !== "assistant") continue;
    const text = m.blocks
      .flatMap((block) => (block.type === "text" ? [block.text] : []))
      .join("\n\n")
      .trim();
    if (text) return text;
  }
  return null;
}

/** Execute a Lounge-native command. True means the composer may clear it. */
export async function runNativeCommand(chatId: string, name: string, args: string): Promise<boolean> {
  const state = useLounge.getState();
  const toast = state.toast;
  const offline = () => {
    toast("No connection — command was not sent");
    return false;
  };
  switch (name) {
    case "new":
      if (!state.connected) return offline();
      startNewChat();
      state.setAppView("chats");
      return true;
    case "compact":
      if (!wsSend({ t: "compact", chatId, instructions: args || undefined })) return offline();
      toast(args ? "Compacting with custom instructions…" : "Compacting context…");
      return true;
    case "name":
      if (!args) {
        toast("Usage: /name <new name>");
        return false;
      }
      if (!wsSend({ t: "rename", chatId, name: args })) return offline();
      toast(`Renaming chat to “${args}”`);
      return true;
    case "session": {
      const stats = state.views[chatId]?.stats;
      if (!stats) {
        if (!wsSend({ t: "stats", chatId })) return offline();
        toast("No stats yet — send a message first.");
        return true;
      }
      const pct = stats.contextUsage?.percent;
      toast(
        `${stats.totalMessages} messages · ${stats.tokens.total.toLocaleString()} tokens${
          pct != null ? ` · context ${Math.round(pct)}%` : ""
        } · $${stats.cost.toFixed(2)}`,
      );
      return true;
    }
    case "copy": {
      const text = lastAssistantText(state.views[chatId]?.messages ?? []);
      if (!text) {
        toast("No assistant answer to copy");
        return false;
      }
      try {
        await navigator.clipboard.writeText(text);
        toast("Copied last assistant answer");
        return true;
      } catch {
        toast("Copy failed");
        return false;
      }
    }
    case "export":
      if (!wsSend({ t: "export_html", chatId })) return offline();
      toast("Exporting standalone HTML…");
      return true;
    default:
      return false;
  }
}
