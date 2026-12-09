import assert from "node:assert/strict";
import { test } from "node:test";
import type { UiBlock, UiMessage } from "./protocol.ts";
import { answerBlockKey, answerBlockKeys } from "./answer-first.ts";

let sequence = 0;

function assistant(blocks: UiBlock[], id = `assistant-${++sequence}`): UiMessage {
  return { kind: "assistant", id, blocks, model: null, stopReason: "stop", usage: null, timestamp: sequence };
}

function user(id = `user-${++sequence}`): UiMessage {
  return { kind: "user", id, text: "question", images: [], timestamp: sequence };
}

function text(value: string): UiBlock {
  return { type: "text", text: value };
}

function tool(name: string, id = `tool-${++sequence}`): UiBlock {
  return { type: "toolCall", id, name, args: {}, status: "ok" };
}

test("text after the final tool call remains the answer", () => {
  const msg = assistant([
    text("I’ll look that up."),
    tool("codemode"),
    text("The first part of the answer."),
    text("The second part of the answer."),
  ]);
  const keys = answerBlockKeys([msg]);
  assert.deepEqual([...keys].sort(), [answerBlockKey(msg.id, 2), answerBlockKey(msg.id, 3)].sort());
});

test("a real answer followed by knowledge bookkeeping displaces a brief acknowledgement", () => {
  const realAnswer = `Ah, that one — of course it feels familiar. ${"This is the substantive musical answer. ".repeat(15)}`;
  const answer = assistant([text(realAnswer), tool("knowledge_edit")], "real-answer");
  const retryRead = assistant([tool("knowledge_read")], "retry-read");
  const retryWrite = assistant([tool("knowledge_edit")], "retry-write");
  const acknowledgement = assistant([text("Noted in the City Pop section of your playlists file for next time 😊")], "acknowledgement");

  const keys = answerBlockKeys([answer, retryRead, retryWrite, acknowledgement]);
  assert.equal(keys.has(answerBlockKey(answer.id, 0)), true);
  assert.equal(keys.has(answerBlockKey(acknowledgement.id, 0)), false);
});

test("memory writes count as post-answer bookkeeping too", () => {
  const realAnswer = assistant([text(`A substantive answer. ${"Details worth keeping visible. ".repeat(20)}`), tool("mnemosyne_remember")]);
  const acknowledgement = assistant([text("Saved to memory.")]);
  const keys = answerBlockKeys([realAnswer, acknowledgement]);
  assert.equal(keys.has(answerBlockKey(realAnswer.id, 0)), true);
  assert.equal(keys.has(answerBlockKey(acknowledgement.id, 0)), false);
});

test("a substantive final answer is never displaced by the bookkeeping exception", () => {
  const earlier = assistant([text(`Earlier prose. ${"A long interim explanation. ".repeat(20)}`), tool("knowledge_edit")]);
  const final = assistant([text(`The actual final answer is substantial too. ${"It contains new conclusions. ".repeat(15)}`)]);
  const keys = answerBlockKeys([earlier, final]);
  assert.equal(keys.has(answerBlockKey(earlier.id, 0)), false);
  assert.equal(keys.has(answerBlockKey(final.id, 0)), true);
});

test("a non-bookkeeping tool preserves the normal answer boundary", () => {
  const earlier = assistant([text(`Interim research notes. ${"A long explanation before more work. ".repeat(20)}`), tool("knowledge_edit")]);
  const research = assistant([tool("codemode")]);
  const final = assistant([text("Done.")]);
  const keys = answerBlockKeys([earlier, research, final]);
  assert.equal(keys.has(answerBlockKey(earlier.id, 0)), false);
  assert.equal(keys.has(answerBlockKey(final.id, 0)), true);
});

test("short pre-tool status text is not promoted over a final answer", () => {
  const status = assistant([text("I’ll save that for next time."), tool("knowledge_edit")]);
  const final = assistant([text("Saved.")]);
  const keys = answerBlockKeys([status, final]);
  assert.equal(keys.has(answerBlockKey(status.id, 0)), false);
  assert.equal(keys.has(answerBlockKey(final.id, 0)), true);
});

test("classification is isolated by user turns", () => {
  const firstAnswer = assistant([text(`First real answer. ${"Visible substantive prose. ".repeat(20)}`), tool("knowledge_edit")]);
  const firstAcknowledgement = assistant([text("Noted.")]);
  const secondAnswer = assistant([text("The next turn’s ordinary answer.")]);
  const keys = answerBlockKeys([firstAnswer, firstAcknowledgement, user(), secondAnswer]);
  assert.equal(keys.has(answerBlockKey(firstAnswer.id, 0)), true);
  assert.equal(keys.has(answerBlockKey(firstAcknowledgement.id, 0)), false);
  assert.equal(keys.has(answerBlockKey(secondAnswer.id, 0)), true);
});
