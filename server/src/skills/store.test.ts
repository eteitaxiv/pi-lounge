import assert from "node:assert/strict";
import { test } from "node:test";
import { setFrontmatterDisabled } from "./store.ts";

const base = `---
name: demo-skill
description: A demo skill.
---

# Demo

Body.
`;

test("setFrontmatterDisabled adds the key when disabling", () => {
  const out = setFrontmatterDisabled(base, true);
  assert.match(out, /disable-model-invocation: true/);
  assert.match(out, /name: demo-skill/);
  assert.match(out, /# Demo/);
});

test("setFrontmatterDisabled replaces an existing value", () => {
  const withFalse = base.replace("description: A demo skill.", "description: A demo skill.\ndisable-model-invocation: false");
  const out = setFrontmatterDisabled(withFalse, true);
  assert.match(out, /disable-model-invocation: true/);
  assert.doesNotMatch(out, /disable-model-invocation: false/);
});

test("setFrontmatterDisabled removes the key when enabling", () => {
  const disabled = setFrontmatterDisabled(base, true);
  const out = setFrontmatterDisabled(disabled, false);
  assert.doesNotMatch(out, /disable-model-invocation/);
  assert.match(out, /description: A demo skill\./);
});

test("setFrontmatterDisabled preserves BOM and CRLF", () => {
  const crlf = "\uFEFF---\r\nname: demo\r\ndescription: Demo.\r\n---\r\nbody\r\n";
  const out = setFrontmatterDisabled(crlf, true);
  assert.ok(out.startsWith("\uFEFF---\r\n"));
  assert.match(out, /disable-model-invocation: true\r\n/);
});

test("setFrontmatterDisabled refuses files without frontmatter", () => {
  assert.throws(() => setFrontmatterDisabled("# No frontmatter\n", true), /no editable frontmatter/);
});