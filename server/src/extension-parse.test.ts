import assert from "node:assert/strict";
import { test } from "node:test";
import { parseOptionLine, parseRequest } from "../../web/src/components/extensionParse.ts";

test("parseOptionLine splits number, label and description", () => {
  assert.deepEqual(parseOptionLine("1. Apple — crisp and red"), {
    index: 1,
    label: "Apple",
    description: "crisp and red",
  });
  assert.deepEqual(parseOptionLine("3. Type something."), {
    index: 3,
    label: "Type something.",
    description: "",
  });
  assert.equal(parseOptionLine("not an option"), null);
});

test("select: extracts header, question, options and previews", () => {
  const p = parseRequest({
    method: "select",
    title: "[Fruit] Pick a fruit?\n\n--- 1. Apple preview ---\nAPPLE-PREVIEW-TEXT",
    options: ["1. Apple — crisp", "2. Banana — soft", "3. Type something."],
  });
  assert.equal(p.mode, "select");
  assert.equal(p.header, "Fruit");
  assert.equal(p.question, "Pick a fruit?");
  assert.equal(p.options.length, 3);
  assert.equal(p.options[0].label, "Apple");
  assert.equal(p.options[0].description, "crisp");
  assert.equal(p.options[0].preview, "APPLE-PREVIEW-TEXT");
  assert.equal(p.options[2].label, "Type something.");
});

test("multi-select input: parses options and instructions out of the title", () => {
  const p = parseRequest({
    method: "input",
    title:
      '[Colors] Pick colors?\n\n1. Red — stop signs\n2. Green — grass\n3. Blue — sky\n\nEnter the numbers of all that apply, comma-separated (e.g. "1,3"). Add "; custom answer" to include your own text, or type only custom text.',
  });
  assert.equal(p.mode, "multi");
  assert.equal(p.header, "Colors");
  assert.equal(p.question, "Pick colors?");
  assert.deepEqual(
    p.options.map((o) => o.label),
    ["Red", "Green", "Blue"],
  );
  assert.match(p.instructions ?? "", /Enter the numbers/);
});

test("custom follow-up input: options are reference, mode is input", () => {
  const p = parseRequest({
    method: "input",
    title: "[Fruit] Pick a fruit?\n\n1. Apple — crisp\n2. Banana — soft\n\nType your answer:",
  });
  assert.equal(p.mode, "input");
  assert.equal(p.question, "Pick a fruit?");
  assert.equal(p.options.length, 2);
  assert.equal(p.instructions, "Type your answer:");
});

test("plain input and confirm pass through", () => {
  const input = parseRequest({ method: "input", title: "Type your answer:" });
  assert.equal(input.mode, "input");
  assert.equal(input.question, "Type your answer:");
  assert.deepEqual(input.options, []);

  const confirm = parseRequest({ method: "confirm", title: "Clear session?", message: "All messages will be lost." });
  assert.equal(confirm.mode, "confirm");
  assert.equal(confirm.question, "Clear session?");
});