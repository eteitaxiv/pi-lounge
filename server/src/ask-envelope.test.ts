import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ASK_ANSWER_PREFIX,
  ASK_ENVELOPE_PREFIX,
  isAskEnvelopeTitle,
  parseAskEnvelope,
  serializeAskAnswers,
} from "./shared/ask-envelope.ts";

const questionnaire = {
  questions: [
    {
      header: "Library",
      question: "Which library?",
      options: [
        { label: "date-fns", description: "Small", preview: "```ts\ncode\n```" },
        { label: "Luxon", description: "Batteries" },
      ],
    },
    {
      header: "Features",
      question: "Which features?",
      multiSelect: true,
      options: [
        { label: "A", description: "first" },
        { label: "B", description: "second" },
      ],
    },
  ],
};

test("parseAskEnvelope reads the versioned title", () => {
  const title = `${ASK_ENVELOPE_PREFIX}\n${JSON.stringify(questionnaire)}`;
  assert.equal(isAskEnvelopeTitle(title), true);
  assert.deepEqual(parseAskEnvelope(title), questionnaire);
});

test("parseAskEnvelope rejects other titles and malformed payloads", () => {
  assert.equal(isAskEnvelopeTitle("Pick one"), false);
  assert.equal(parseAskEnvelope("Pick one"), null);
  assert.equal(parseAskEnvelope(`${ASK_ENVELOPE_PREFIX}\n{nope`), null);
  assert.equal(parseAskEnvelope(`${ASK_ENVELOPE_PREFIX}\n{"questions":[{"header":7}]}`), null);
  assert.equal(parseAskEnvelope(`${ASK_ENVELOPE_PREFIX}\n{"questions":{}}`), null);
});

test("serializeAskAnswers produces the answer envelope", () => {
  const answers = [
    { questionIndex: 0, question: "Which library?", kind: "option" as const, answer: "date-fns", preview: "p" },
    { questionIndex: 1, question: "Which features?", kind: "multi" as const, answer: null, selected: ["A"] },
  ];
  const value = serializeAskAnswers(answers);
  assert.ok(value.startsWith(`${ASK_ANSWER_PREFIX}\n`));
  assert.deepEqual(JSON.parse(value.slice(ASK_ANSWER_PREFIX.length).trim()), { answers });
});