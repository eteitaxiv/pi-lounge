import assert from "node:assert/strict";
import { test } from "node:test";
import {
  composeFormText,
  interpolateTemplate,
  parseOpenUI,
  type OpenNode,
} from "../../web/src/components/openui.ts";

const card = (node: OpenNode) => {
  assert.equal(node.type, "card");
  return node as Extract<OpenNode, { type: "card" }>;
};

test("parses a card with buttons and prompt actions", () => {
  const result = parseOpenUI(
    JSON.stringify({
      type: "card",
      title: "Pick a plan",
      children: [
        {
          type: "buttons",
          items: [
            { label: "Basic", action: { do: "prompt", text: "I choose Basic" }, tone: "primary" },
            { label: "Docs", action: { do: "link", url: "https://example.com" } },
          ],
        },
      ],
    }),
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const root = card(result.nodes[0]);
  assert.equal(root.title, "Pick a plan");
  const buttons = root.children[0] as Extract<OpenNode, { type: "buttons" }>;
  assert.equal(buttons.items.length, 2);
  assert.deepEqual(buttons.items[0].action, { do: "prompt", text: "I choose Basic" });
  assert.deepEqual(buttons.items[1].action, { do: "link", url: "https://example.com" });
});

test("accepts a bare array and a {nodes} wrapper", () => {
  const array = parseOpenUI(JSON.stringify([{ type: "divider" }, { type: "text", text: "hi" }]));
  assert.equal(array.ok, true);
  if (array.ok) assert.deepEqual(array.nodes.map((n) => n.type), ["divider", "text"]);

  const wrapped = parseOpenUI(JSON.stringify({ nodes: [{ type: "badge", text: "new" }] }));
  assert.equal(wrapped.ok, true);
  if (wrapped.ok) assert.equal(wrapped.nodes[0].type, "badge");
});

test("rejects invalid JSON and unknown node types", () => {
  const bad = parseOpenUI("{not json");
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.match(bad.error, /invalid JSON/);

  const unknown = parseOpenUI(JSON.stringify({ type: "script", src: "evil.js" }));
  assert.equal(unknown.ok, false);
  if (!unknown.ok) assert.match(unknown.error, /unknown node type/);
});

test("rejects non-http links and unsafe actions", () => {
  const result = parseOpenUI(
    JSON.stringify({
      type: "buttons",
      items: [
        { label: "bad", action: { do: "link", url: "javascript:alert(1)" } },
        { label: "ok", action: { do: "link", url: "https://example.com" } },
      ],
    }),
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const buttons = result.nodes[0] as Extract<OpenNode, { type: "buttons" }>;
  assert.equal(buttons.items.length, 1);
  assert.equal(buttons.items[0].label, "ok");
});

test("form fields parse and compose a message", () => {
  const result = parseOpenUI(
    JSON.stringify({
      type: "form",
      submitLabel: "Book",
      action: { do: "prompt", template: "Booking: ${name} on ${date}" },
      fields: [
        { type: "input", name: "name", label: "Name" },
        { type: "select", name: "date", label: "Date", options: ["Mon", "Tue"] },
      ],
    }),
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const form = result.nodes[0] as Extract<OpenNode, { type: "form" }>;
  assert.equal(form.submitLabel, "Book");
  assert.equal(form.fields.length, 2);
  assert.deepEqual(form.fields[1], {
    type: "select",
    name: "date",
    label: "Date",
    options: [
      { label: "Mon", value: "Mon" },
      { label: "Tue", value: "Tue" },
    ],
  });
  assert.equal(
    composeFormText(form, { name: "Muratcan", date: "Tue" }),
    "Booking: Muratcan on Tue",
  );
});

test("form without a template falls back to label: value lines", () => {
  const result = parseOpenUI(
    JSON.stringify({
      type: "form",
      action: { do: "prompt", text: "New request" },
      fields: [{ type: "input", name: "city", label: "City" }],
    }),
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const form = result.nodes[0] as Extract<OpenNode, { type: "form" }>;
  assert.equal(composeFormText(form, { city: "Istanbul" }), "New request\nCity: Istanbul");
});

test("interpolateTemplate leaves unknown fields empty", () => {
  assert.equal(interpolateTemplate("${a}-${b}-${a}", { a: "x" }), "x--x");
});

test("progress clamps and table coerces cells", () => {
  const result = parseOpenUI(
    JSON.stringify([
      { type: "progress", value: 150, max: 100 },
      { type: "table", columns: ["A"], rows: [[1, true, null]] },
    ]),
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const progress = result.nodes[0] as Extract<OpenNode, { type: "progress" }>;
  assert.equal(progress.value, 100);
  const table = result.nodes[1] as Extract<OpenNode, { type: "table" }>;
  assert.deepEqual(table.rows, [["1", "true", ""]]);
});

test("tabs, accordion and compact forms accept the intuitive content aliases", () => {
  const result = parseOpenUI(
    JSON.stringify({
      type: "card",
      children: [
        {
          type: "tabs",
          items: [
            { label: "Tab A", content: { type: "text", text: "First tab body." } },
            { label: "Tab B", content: [{ type: "text", text: "Second tab body." }] },
          ],
        },
        {
          type: "accordion",
          items: [{ title: "More", content: { type: "text", text: "Expanded body." } }],
        },
        {
          type: "form",
          fields: [{ name: "note", label: "Quick note", placeholder: "Type something." }],
          submit: { label: "Append", action: { do: "prompt", text: "Append to notes: ${note}" } },
        },
      ],
    }),
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const root = card(result.nodes[0]);
  const tabs = root.children[0] as Extract<OpenNode, { type: "tabs" }>;
  assert.equal(tabs.tabs.length, 2);
  assert.equal(tabs.tabs[0].children[0].type, "text");
  assert.equal(tabs.tabs[1].children[0].type, "text");
  const accordion = root.children[1] as Extract<OpenNode, { type: "accordion" }>;
  assert.equal(accordion.sections[0].children[0].type, "text");
  const form = root.children[2] as Extract<OpenNode, { type: "form" }>;
  assert.equal(form.fields[0].type, "input");
  assert.equal(form.submitLabel, "Append");
  assert.equal(composeFormText(form, { note: "remember this" }), "Append to notes: remember this");
});

test("canonical tabs and accordion children arrays remain supported", () => {
  const result = parseOpenUI(
    JSON.stringify([
      { type: "tabs", tabs: [{ label: "One", children: [{ type: "divider" }] }] },
      { type: "accordion", sections: [{ title: "One", children: [{ type: "divider" }] }] },
    ]),
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const tabs = result.nodes[0] as Extract<OpenNode, { type: "tabs" }>;
  const accordion = result.nodes[1] as Extract<OpenNode, { type: "accordion" }>;
  assert.equal(tabs.tabs[0].children[0].type, "divider");
  assert.equal(accordion.sections[0].children[0].type, "divider");
});

test("deep nesting is refused", () => {
  let node: any = { type: "text", text: "bottom" };
  for (let i = 0; i < 20; i++) node = { type: "card", children: [node] };
  const result = parseOpenUI(JSON.stringify(node));
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /too deep/);
});