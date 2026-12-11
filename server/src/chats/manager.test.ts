import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ChatManager, type ChatEvents } from "./manager.ts";

/**
 * A pi RPC child that behaves like an extension command with a settings
 * wizard. On `/wizard` it raises a select dialog and reports `handled` only
 * once the client answers — which is exactly how pi awaits a handler that is
 * blocked on ctx.ui.select before acknowledging the prompt. `/noisy` emits
 * ambient records (setStatus, notify) and finishes without any dialog.
 */
const FAKE_PI = `#!/usr/bin/env node
let buffer = "";
const write = (r) => process.stdout.write(JSON.stringify(r) + "\\n");
const respond = (c, data) => write({ id: c.id, type: "response", command: c.type, success: true, data });
const state = {
  model: { id: "fake", name: "Fake", provider: "test" }, thinkingLevel: "high", steeringMode: "one-at-a-time",
  autoCompactionEnabled: true, sessionFile: null, sessionName: null, isStreaming: false, pendingMessageCount: 0,
};
const stats = { userMessages: 0, assistantMessages: 0, toolCalls: 0, toolResults: 0, totalMessages: 0, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }, cost: 0 };
const waiting = new Map();
function handle(command) {
  switch (command.type) {
    case "get_state": return respond(command, state);
    case "get_available_models": return respond(command, { models: [] });
    case "get_available_thinking_levels": return respond(command, { levels: ["high"] });
    case "get_commands": return respond(command, { commands: [] });
    case "get_messages": return respond(command, { messages: [] });
    case "get_session_stats": return respond(command, stats);
    case "prompt": {
      const message = String(command.message ?? "");
      if (message === "/wizard") {
        waiting.set("dlg-1", command);
        write({ type: "extension_ui_request", id: "dlg-1", method: "select", title: "ImageRouter — what do you want to change?", options: ["API key: 53a5…dd87", "Model: krea/krea-2-turbo", "Done"] });
        return; // no response until the dialog is answered
      }
      if (message === "/noisy") {
        write({ type: "extension_ui_request", id: "st-1", method: "setStatus", statusKey: "x", statusText: "working" });
        write({ type: "extension_ui_request", id: "nt-1", method: "notify", message: "done" });
        return respond(command, { disposition: "handled" });
      }
      return respond(command, { disposition: "started" });
    }
    case "extension_ui_response": {
      const prompt = waiting.get(command.id);
      waiting.delete(command.id);
      if (prompt) respond(prompt, { disposition: "handled" });
      return;
    }
    default: return respond(command, {});
  }
}
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let index;
  while ((index = buffer.indexOf("\\n")) !== -1) {
    const line = buffer.slice(0, index);
    buffer = buffer.slice(index + 1);
    if (line.trim()) handle(JSON.parse(line));
  }
});
process.stdin.on("end", () => process.exit(0));
`;

function fakePi(): { bin: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "lounge-manager-test-"));
  const bin = join(dir, "fake-pi.mjs");
  writeFileSync(bin, FAKE_PI);
  chmodSync(bin, 0o755);
  return { bin, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until(condition: () => boolean, label: string, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition() && Date.now() < deadline) await sleep(25);
  assert.ok(condition(), `timed out waiting for ${label}`);
}

test("a wizard's first dialog acknowledges the pending slash prompt and carries its command", async () => {
  const { bin, cleanup } = fakePi();
  const manager = new ChatManager(bin, tmpdir());
  const dialogs: any[] = [];
  const events: ChatEvents = {
    onUpdate() {},
    onState() {},
    onEnded() {},
    onListChanged() {},
    onCustomUi() {},
    onExtensionUi(_chatId, request) {
      dialogs.push(request);
    },
  };
  manager.addListener(events);
  try {
    const view = await manager.create({ chatId: "chat-wizard" });
    let dialogSeen = false;
    let resolved = false;
    const run = manager
      .prompt(view.chatId, "/wizard", undefined, () => {
        dialogSeen = true;
      })
      .then((disposition) => {
        resolved = true;
        return disposition;
      });

    await until(() => dialogs.length > 0, "the select dialog");
    assert.equal(dialogSeen, true, "the dialog hook fires as soon as the wizard asks");
    assert.equal(dialogs[0].command, "/wizard", "the dialog is tagged with the command that raised it");
    assert.equal(dialogs[0].options.length, 3);
    await sleep(75);
    assert.equal(resolved, false, "prompt() itself still waits for pi's disposition");

    assert.equal(manager.snapshot(view.chatId)?.extensionUi.length, 1);
    manager.respondExtensionUi(view.chatId, dialogs[0].id, { value: "Done" });
    assert.equal(await run, "handled");
    assert.equal(manager.snapshot(view.chatId)?.extensionUi.length, 0, "answering retires the card");
  } finally {
    await manager.shutdownAll();
    cleanup();
  }
});

test("ambient records and non-slash prompts never count as a dialog", async () => {
  const { bin, cleanup } = fakePi();
  const manager = new ChatManager(bin, tmpdir());
  const notices: string[] = [];
  manager.addListener({
    onUpdate(_chatId, update) {
      if (update.append?.kind === "notice") notices.push(update.append.text);
    },
    onState() {},
    onEnded() {},
    onListChanged() {},
    onCustomUi() {},
    onExtensionUi() {
      throw new Error("ambient records must not become dialogs");
    },
  });
  try {
    const view = await manager.create({ chatId: "chat-noisy" });
    let hooked = 0;
    const disposition = await manager.prompt(view.chatId, "/noisy", undefined, () => {
      hooked++;
    });
    assert.equal(disposition, "handled");
    assert.equal(hooked, 0, "setStatus/notify are not an acceptance signal");
    const started = await manager.prompt(view.chatId, "hello", undefined, () => {
      hooked++;
    });
    assert.equal(started, "started");
    assert.equal(hooked, 0);
    await until(() => notices.includes("done"), "the notify to become a notice");
  } finally {
    await manager.shutdownAll();
    cleanup();
  }
});
