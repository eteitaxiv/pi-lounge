import assert from "node:assert/strict";
import { test } from "node:test";
import { ChatViewAssembler } from "./view.ts";

function run(asm: ChatViewAssembler, records: any[]) {
  const updates: any[] = [];
  for (const r of records) {
    const u = asm.handleRecord(r);
    if (u) updates.push(u);
  }
  return updates;
}

test("assembles a basic user → assistant stream", () => {
  const asm = new ChatViewAssembler();
  const updates = run(asm, [
    { type: "agent_start" },
    { type: "message_start", message: { role: "user", content: "Hello" } },
    { type: "message_end", message: { role: "user", content: "Hello", timestamp: 1 } },
    {
      type: "message_start",
      message: { role: "assistant", content: [], stopReason: "pending" },
    },
    { type: "message_update", assistantMessageEvent: { type: "text_start", contentIndex: 0 } },
    { type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "Hi " } },
    { type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "there" } },
    {
      type: "message_end",
      message: { role: "assistant", content: [{ type: "text", text: "Hi there" }], model: "test-model", stopReason: "stop", timestamp: 2 },
    },
    { type: "agent_settled", aborted: false },
  ]);

  assert.equal(asm.messages.length, 2);
  assert.equal(asm.messages[0].kind, "user");
  assert.equal((asm.messages[0] as any).text, "Hello");
  const a = asm.messages[1] as any;
  assert.equal(a.kind, "assistant");
  assert.deepEqual(a.blocks, [{ type: "text", text: "Hi there" }]);
  assert.equal(asm.meta.running, false);
  assert.equal(asm.streaming, null);
  // last streaming update before message_end had the accumulated text
  const streamUpdates = updates.filter((u) => u.streaming);
  assert.equal(streamUpdates.at(-1).streaming.blocks[0].text, "Hi there");
  // message_end cleared streaming and appended
  const last = updates.at(-2);
  assert.equal(last.streaming, null);
  assert.equal(last.append.kind, "assistant");
});

test("assembles tool calls and patches status from toolResult", () => {
  const asm = new ChatViewAssembler();
  run(asm, [
    { type: "message_end", message: { role: "user", content: "run ls", timestamp: 1 } },
    { type: "message_start", message: { role: "assistant", content: [] } },
    {
      type: "message_update",
      assistantMessageEvent: { type: "toolcall_start", contentIndex: 0, id: "call_1", toolName: "bash" },
    },
    {
      type: "message_update",
      assistantMessageEvent: { type: "toolcall_delta", contentIndex: 0, delta: '{"command":"ls"}' },
    },
    {
      type: "message_update",
      assistantMessageEvent: { type: "toolcall_end", contentIndex: 0, toolCall: { id: "call_1", name: "bash", arguments: { command: "ls" } } },
    },
    {
      type: "message_end",
      message: {
        role: "assistant",
        content: [{ type: "toolCall", id: "call_1", name: "bash", arguments: { command: "ls" } }],
        stopReason: "toolUse",
        timestamp: 2,
      },
    },
    { type: "tool_execution_start", toolCallId: "call_1", toolName: "bash", args: { command: "ls" } },
    { type: "tool_execution_end", toolCallId: "call_1", toolName: "bash", result: {}, isError: false },
    {
      type: "message_end",
      message: {
        role: "toolResult",
        toolCallId: "call_1",
        toolName: "bash",
        content: [{ type: "text", text: "file.txt" }],
        isError: false,
        timestamp: 3,
      },
    },
  ]);

  const a = asm.messages.find((m) => m.kind === "assistant") as any;
  assert.equal(a.blocks[0].type, "toolCall");
  assert.equal(a.blocks[0].status, "ok"); // patched by the toolResult
  const tr = asm.messages.find((m) => m.kind === "toolResult") as any;
  assert.equal(tr.text, "file.txt");
  assert.equal(tr.isError, false);
});

test("tool results keep image blocks for the renderer", () => {
  const asm = new ChatViewAssembler();
  run(asm, [
    {
      type: "message_end",
      message: {
        role: "toolResult",
        toolCallId: "call_img",
        toolName: "codemode",
        content: [
          { type: "text", text: "here is the image" },
          { type: "image", data: "QUJD", mimeType: "image/png" },
        ],
        timestamp: 1,
      },
    },
  ]);
  const m = asm.messages[0] as any;
  assert.equal(m.kind, "toolResult");
  assert.equal(m.text, "here is the image");
  assert.equal(m.images.length, 1);
  assert.deepEqual(m.images[0], { data: "QUJD", mimeType: "image/png" });
});

test("thinking blocks accumulate and finalize with authoritative content", () => {
  const asm = new ChatViewAssembler();
  run(asm, [
    { type: "message_start", message: { role: "assistant", content: [] } },
    { type: "message_update", assistantMessageEvent: { type: "thinking_start", contentIndex: 0 } },
    { type: "message_update", assistantMessageEvent: { type: "thinking_delta", contentIndex: 0, delta: "hmm " } },
    { type: "message_update", assistantMessageEvent: { type: "thinking_delta", contentIndex: 0, delta: "hmm" } },
    { type: "message_update", assistantMessageEvent: { type: "thinking_end", contentIndex: 0, content: "hmm hmm" } },
    {
      type: "message_end",
      message: { role: "assistant", content: [{ type: "thinking", thinking: "hmm hmm" }, { type: "text", text: "Done" }], timestamp: 1 },
    },
  ]);
  const a = asm.messages[0] as any;
  assert.equal(a.blocks[0].thinking, "hmm hmm");
  assert.equal(a.blocks[1].text, "Done");
});

test("streaming recovers if message_start was missed mid-turn", () => {
  const asm = new ChatViewAssembler();
  const updates = run(asm, [
    { type: "agent_start" },
    { type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "recovered" } },
  ]);
  assert.ok(asm.streaming);
  assert.equal(asm.streaming!.blocks[0].type, "text");
  assert.equal((asm.streaming!.blocks[0] as any).text, "recovered");
  assert.ok(updates.some((u) => u.streaming));
});

test("agent_settled clears a half-finished stream (abort without message_end)", () => {
  const asm = new ChatViewAssembler();
  const updates = run(asm, [
    { type: "agent_start" },
    { type: "message_start", message: { role: "assistant", content: [] } },
    { type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "partial" } },
    { type: "agent_settled", aborted: true },
  ]);
  assert.equal(asm.streaming, null);
  assert.equal(updates.at(-1).streaming, null);
  assert.equal(asm.meta.running, false);
});

test("queue_update and session_info_changed patch meta", () => {
  const asm = new ChatViewAssembler();
  const updates = run(asm, [
    { type: "queue_update", steering: ["a"], followUp: [] },
    { type: "session_info_changed", name: "My chat" },
  ]);
  assert.deepEqual(asm.meta.queue, { steering: ["a"] });
  assert.equal(asm.meta.title, "My chat");
  assert.ok(updates[0].patch.queue);
  assert.equal(updates[1].patch.title, "My chat");
});

test("queue_update replaces the full steering array and ignores follow-up", () => {
  const asm = new ChatViewAssembler();
  run(asm, [
    { type: "queue_update", steering: ["first"], followUp: [] },
    { type: "queue_update", steering: ["second", "third"], followUp: ["not exposed"] },
  ]);
  assert.deepEqual(asm.meta.queue, { steering: ["second", "third"] });
});

test("user message sets lazy title from text", () => {
  const asm = new ChatViewAssembler();
  run(asm, [{ type: "message_end", message: { role: "user", content: "What is the best gamba recording?", timestamp: 1 } }]);
  assert.equal(asm.meta.title, "What is the best gamba recording?");
});

test("user message with images extracts image blocks", () => {
  const asm = new ChatViewAssembler();
  run(asm, [
    {
      type: "message_end",
      message: {
        role: "user",
        content: [{ type: "text", text: "look" }, { type: "image", data: "abc", mimeType: "image/png" }],
        timestamp: 1,
      },
    },
  ]);
  const u = asm.messages[0] as any;
  assert.equal(u.text, "look");
  assert.equal(u.images.length, 1);
  assert.equal(u.images[0].mimeType, "image/png");
});
