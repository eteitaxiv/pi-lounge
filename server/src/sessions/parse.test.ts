import assert from "node:assert/strict";
import { test } from "node:test";
import { activeBranch, branchToMessages, parseSession, sessionTitle } from "./parse.ts";

const sample = [
  JSON.stringify({ type: "session", version: 3, id: "u1", timestamp: "2026-01-01T00:00:00.000Z", cwd: "/w" }),
  JSON.stringify({ type: "message", id: "a", parentId: null, timestamp: "2026-01-01T00:00:01.000Z", message: { role: "user", content: "Hello pi", timestamp: 1 } }),
  JSON.stringify({
    type: "message",
    id: "b",
    parentId: "a",
    timestamp: "2026-01-01T00:00:02.000Z",
    message: { role: "assistant", content: [{ type: "text", text: "Hi!" }], model: "m", stopReason: "stop", timestamp: 2 },
  }),
  JSON.stringify({ type: "message", id: "c", parentId: "b", timestamp: "2026-01-01T00:00:03.000Z", message: { role: "user", content: "Bye", timestamp: 3 } }),
].join("\n");

test("parses header and entries, walks active branch", () => {
  const p = parseSession(sample);
  assert.equal(p.header?.id, "u1");
  assert.equal(p.entries.length, 3);
  assert.deepEqual(
    p.branch.map((e) => e.id),
    ["a", "b", "c"],
  );
});

test("branch follows parentId links when entries are out of tree order", () => {
  // A fork: last entry is a child of "a" (branch off the first message)
  const forked = [
    { type: "message", id: "a", parentId: null, timestamp: "t", message: { role: "user", content: "q", timestamp: 1 } },
    { type: "message", id: "b", parentId: "a", timestamp: "t", message: { role: "assistant", content: [{ type: "text", text: "r1" }], timestamp: 2 } },
    { type: "message", id: "c", parentId: "a", timestamp: "t", message: { role: "assistant", content: [{ type: "text", text: "r2" }], timestamp: 3 } },
  ];
  const branch = activeBranch(forked as any);
  assert.deepEqual(
    branch.map((e) => e.id),
    ["a", "c"],
  );
});

test("converts branch to UiMessages and derives title", () => {
  const p = parseSession(sample);
  const msgs = branchToMessages(p.branch);
  assert.equal(msgs.length, 3);
  assert.equal(msgs[0].kind, "user");
  assert.equal(msgs[1].kind, "assistant");
  assert.equal((msgs[1] as any).blocks[0].text, "Hi!");
  assert.equal(sessionTitle(p), "Hello pi");
});

test("session_info name wins over first message for title", () => {
  const withName = sample + "\n" + JSON.stringify({ type: "session_info", id: "n", parentId: "c", timestamp: "t", name: "Named chat" });
  const p = parseSession(withName);
  assert.equal(sessionTitle(p), "Named chat");
});

test("toolResult status feeds toolCall blocks", () => {
  const text = [
    { type: "message", id: "a", parentId: null, timestamp: "t", message: { role: "user", content: "run", timestamp: 1 } },
    {
      type: "message",
      id: "b",
      parentId: "a",
      timestamp: "t",
      message: { role: "assistant", content: [{ type: "toolCall", id: "call_1", name: "bash", arguments: { command: "ls" } }], timestamp: 2 },
    },
    {
      type: "message",
      id: "c",
      parentId: "b",
      timestamp: "t",
      message: { role: "toolResult", toolCallId: "call_1", toolName: "bash", content: [{ type: "text", text: "out" }], isError: true, timestamp: 3 },
    },
  ]
    .map((e) => JSON.stringify(e))
    .join("\n");
  const msgs = branchToMessages(parseSession(text).branch);
  const a = msgs.find((m) => m.kind === "assistant") as any;
  assert.equal(a.blocks[0].status, "error");
});

test("skips blank and unparseable lines gracefully", () => {
  const dirty = "\n{broken json\n" + sample;
  const p = parseSession(dirty);
  assert.equal(p.header?.id, "u1");
});
