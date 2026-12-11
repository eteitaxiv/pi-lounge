import assert from "node:assert/strict";
import { test } from "node:test";
import { parseOption, parseOptionLine, parseRequest } from "../../web/src/components/extensionParse.ts"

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

test("plain select options survive verbatim — the /imagerouter wizard menu", () => {
  // pi-ete-imagerouter matches the reply with startsWith/===; a dropped option
  // is a card with nothing to click (the 2026-12-11 "looks CLI-only" bug).
  const options = ["API key: 53a5…dd87", "Model: krea/krea-2-turbo", "Output: /home/x/Workspace/images (png)", "Done"];
  const p = parseRequest({ method: "select", title: "ImageRouter — what do you want to change?", options });
  assert.equal(p.mode, "select");
  assert.equal(p.question, "ImageRouter — what do you want to change?");
  assert.equal(p.options.length, 4);
  assert.deepEqual(p.options.map((o) => o.raw), options);
  assert.deepEqual(p.options.map((o) => o.index), [1, 2, 3, 4]);
  assert.deepEqual(p.options.map((o) => o.label), options);
});

test("plain options split label and detail for display but keep the raw string", () => {
  const o = parseOption("krea/krea-2-turbo — $0.04/img", 7);
  assert.equal(o.index, 8);
  assert.equal(o.label, "krea/krea-2-turbo");
  assert.equal(o.description, "$0.04/img");
  assert.equal(o.raw, "krea/krea-2-turbo — $0.04/img");
  // A leading digit is not the numbered grammar.
  assert.equal(parseOptionLine("3D render"), null);
  assert.equal(parseOption("3D render", 0).raw, "3D render");
});

test("numbered pi-ete-ask options round-trip their exact line", () => {
  const p = parseRequest({ method: "select", title: "Pick one:", options: ["1. Apple — crisp", "2. Banana"] });
  assert.equal(p.options[0].raw, "1. Apple — crisp");
  assert.equal(p.options[0].label, "Apple");
  assert.equal(p.options[0].index, 1);
  assert.equal(p.options[1].raw, "2. Banana");
  // Mixed lists keep both grammars.
  const mixed = parseRequest({ method: "select", title: "Pick:", options: ["1. Apple — crisp", "Done"] });
  assert.deepEqual(mixed.options.map((o) => o.raw), ["1. Apple — crisp", "Done"]);
});

test("multi-select fallback options carry their raw line", () => {
  const p = parseRequest({
    method: "input",
    title: "[Colors] Pick colors?\n\n1. Red — stop signs\n2. Green — grass\n\nEnter the numbers of all that apply",
  });
  assert.equal(p.mode, "multi");
  assert.equal(p.options[0].raw, "1. Red — stop signs");
});