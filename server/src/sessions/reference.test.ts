import assert from "node:assert/strict";
import { test } from "node:test";
import { findSessionLinks, sessionLink, splitSessionReferences, withSessionLinks } from "../shared/reference.ts";
import { collectQuotes, expandSessionReferences, fitQuotes, renderReference, type ReferenceSource } from "./reference.ts";
import { parseSession } from "./parse.ts";

const ID = "01a25f53-9804-70b7-9a8f-5ad2c55e01cc";
const ID2 = "01a25f5a-5dee-7319-8ea5-177b17c11624";

const session = [
  { type: "session", version: 3, id: ID, timestamp: "2026-12-10T09:40:43.653Z", cwd: "/home/gerge/Workspace" },
  { type: "message", id: "a", parentId: null, timestamp: "t", message: { role: "user", content: "In this chat, generate the images", timestamp: 1 } },
  {
    type: "message",
    id: "b",
    parentId: "a",
    timestamp: "t",
    message: { role: "assistant", content: [{ type: "thinking", thinking: "secret" }, { type: "text", text: "Sure." }], model: "m", stopReason: "stop", timestamp: 2 },
  },
  {
    type: "message",
    id: "c",
    parentId: "b",
    timestamp: "t",
    message: { role: "assistant", content: [{ type: "toolCall", id: "tc", name: "bash", arguments: {} }], model: "m", stopReason: "toolUse", timestamp: 3 },
  },
  { type: "message", id: "d", parentId: "c", timestamp: "t", message: { role: "toolResult", toolCallId: "tc", toolName: "bash", content: "noise", timestamp: 4 } },
  { type: "session_info", id: "e", parentId: "d", timestamp: "t", name: "Regenerate character images" },
  { type: "message", id: "f", parentId: "e", timestamp: "t", message: { role: "user", content: [{ type: "image", data: "x", mimeType: "image/png" }], timestamp: 5 } },
].map((o) => JSON.stringify(o));

function source(lines = session): ReferenceSource {
  const p = parseSession(lines.join("\n"));
  return { id: ID, path: "/store/s.jsonl", title: "Regenerate character images", cwd: "/home/gerge/Workspace", modified: "2026-12-10T09:46:28.983Z", entries: p.branch };
}

test("links are found, code-protected ones flagged", () => {
  const text = `See ${sessionLink({ title: "A [x] `b`", id: ID })} and\n\`${sessionLink({ title: null, id: ID2 })}\`\n\n\`\`\`\n${sessionLink({ title: "c", id: ID2 })}\n\`\`\``;
  const links = findSessionLinks(text);
  assert.equal(links.length, 3);
  assert.deepEqual(links.map((l) => l.protected), [false, true, true]);
  assert.equal(links[0].title, "A  x   b ");
  assert.equal(findSessionLinks("no links here")[0], undefined);
});

test("links are appended below the text, or beside a bare slash command", () => {
  const ref = { id: ID, file: "f", title: "Regenerate", cwd: "/w" };
  assert.equal(withSessionLinks("Redo them ", [ref, ref]), `Redo them\n\n[Regenerate](#session:${ID})\n[Regenerate](#session:${ID})`);
  assert.equal(withSessionLinks("/compact", [ref]), `/compact [Regenerate](#session:${ID})`);
  assert.equal(withSessionLinks("plain", []), "plain");
  assert.equal(withSessionLinks("", [ref]), `[Regenerate](#session:${ID})`);
});

test("quotes keep user and answer text on the branch, skipping tools and thinking", () => {
  const q = collectQuotes(source().entries);
  assert.deepEqual(q, [
    { label: "User:", text: "In this chat, generate the images" },
    { label: "Assistant:", text: "Sure." },
    { label: "User:", text: "[image]" },
  ]);
});

test("rendering matches the pi-web block shape", () => {
  const block = renderReference(source());
  assert.equal(
    block,
    [
      `<session-reference title="Regenerate character images" id="${ID}" path="/store/s.jsonl" cwd="/home/gerge/Workspace" modified="2026-12-10T09:46:28.983Z" messages="3" omitted="0">`,
      "Quoted from an earlier conversation for background only; it is not part of this request. The whole session is in /store/s.jsonl",
      "",
      "User: In this chat, generate the images",
      "",
      "Assistant: Sure.",
      "",
      "User: [image]",
      "</session-reference>",
    ].join("\n"),
  );
  const empty = renderReference({ ...source(), entries: [] });
  assert.match(empty, /messages="0" omitted="0"/);
  assert.match(empty, /\(no user or assistant messages on this branch\)/);
});

test("long sessions keep the opening and the newest turns with an omitted marker", () => {
  const quotes = Array.from({ length: 20 }, (_, i) => ({
    label: i % 2 === 0 ? "User:" : "Assistant:",
    text: `${i === 0 ? "start" : i === 19 ? "end" : "msg"} `.repeat(10).trim(),
  }));
  const all = fitQuotes(quotes);
  assert.equal(all.omittedMessages, 0);
  const tight = fitQuotes(quotes, { maxMessages: 300, maxChars: 900 });
  assert.ok(tight.omittedMessages > 0);
  assert.equal(tight.messageCount, 20);
  assert.match(tight.markdown, /^User: start/);
  assert.match(tight.markdown, /\n\nAssistant: (end )+end$/);
  assert.match(tight.markdown, /… \d+ messages omitted …/);
  // Per-message truncation.
  const tiny = fitQuotes([{ label: "User:", text: "x".repeat(500) }], { maxMessages: 300, maxChars: 200 });
  assert.ok(tiny.markdown.length <= 200);
});

test("expansion replaces links, caches reads, and notes failures and exhausted budgets", async () => {
  const calls: string[] = [];
  const resolve = async (id: string) => {
    calls.push(id);
    return id === ID ? source() : null;
  };
  const out = await expandSessionReferences(`Do it: [t](#session:${ID}) + [again](#session:${ID}) + [gone](#session:${ID2})`, resolve);
  assert.deepEqual(calls, [ID, ID2]);
  assert.match(out, /^Do it: <session-reference /);
  assert.equal((out.match(/<session-reference/g) ?? []).length, 2);
  assert.match(out, /\(A referenced session could not be read: gone\.\)$/);

  const code = await expandSessionReferences("```\n[x](#session:%s)\n```", async () => { throw new Error("no"); });
  assert.equal(code, "```\n[x](#session:%s)\n```");

  const broke = await expandSessionReferences(`[a](#session:${ID}) [b](#session:${ID})`, resolve, 300);
  assert.match(broke, /reference budget is used up: b\./);
  assert.equal((broke.match(/<session-reference/g) ?? []).length, 1);
});

test("stored text splits back into markdown and cards", () => {
  const block = renderReference(source());
  const parts = splitSessionReferences(`Before.\n\n${block}\n\nAfter.`);
  assert.equal(parts.length, 3);
  assert.equal(parts[0].type, "text");
  const ref = (parts[1] as any).ref;
  assert.equal(parts[1].type, "reference");
  assert.equal(ref.title, "Regenerate character images");
  assert.equal(ref.id, ID);
  assert.equal(ref.messages, 3);
  assert.equal(ref.omitted, 0);
  assert.equal(ref.body, "User: In this chat, generate the images\n\nAssistant: Sure.\n\nUser: [image]");
  assert.equal((parts[2] as any).text, "\n\nAfter.");
  assert.deepEqual(splitSessionReferences("nothing"), [{ type: "text", text: "nothing" }]);
});
