import assert from "node:assert/strict";
import { test } from "node:test";
import { parseSkillFrontmatter } from "./store.ts";

const arcane = `---
name: arcane-api
description: Manage Arcane (Docker management dashboard) on hel via its REST API - containers, images, image update checks, jobs, events, projects. Use when Muratcan mentions Arcane, image update check notifications/errors, or asks to inspect or act on hel's Docker stack through Arcane.
tags: [arcane, docker, hel, api, monitoring]
triggers:
  - 'Arcane "image update check" / "update check failed" notifications'
  - checking hel containers/images/status through Arcane
  - stale or ghost image update records causing recurring error notifications
---

# Arcane API

Body starts here.
`;

test("parseSkillFrontmatter reads scalars, inline lists and block lists", () => {
  const parsed = parseSkillFrontmatter(arcane);
  assert.ok(parsed);
  assert.deepEqual(parsed.entries[0], { key: "name", value: "arcane-api" });
  assert.match(String(parsed.entries[1].value), /^Manage Arcane/);
  assert.deepEqual(parsed.entries[2], {
    key: "tags",
    value: ["arcane", "docker", "hel", "api", "monitoring"],
  });
  assert.deepEqual(parsed.entries[3], {
    key: "triggers",
    value: [
      'Arcane "image update check" / "update check failed" notifications',
      "checking hel containers/images/status through Arcane",
      "stale or ghost image update records causing recurring error notifications",
    ],
  });
});

test("parseSkillFrontmatter strips frontmatter from the body", () => {
  const parsed = parseSkillFrontmatter(arcane);
  assert.ok(parsed);
  assert.ok(parsed.body.startsWith("# Arcane API"));
  assert.ok(!parsed.body.includes("tags:"));
  assert.ok(!parsed.body.startsWith("---"));
});

test("parseSkillFrontmatter keeps quoted colons and apostrophes intact", () => {
  const parsed = parseSkillFrontmatter(`---
name: demo
description: "Use when: the user says 'grab this' — always."
---
body
`);
  assert.ok(parsed);
  assert.equal(parsed.entries[1].value, "Use when: the user says 'grab this' — always.");
});

test("parseSkillFrontmatter reads one-level maps", () => {
  const parsed = parseSkillFrontmatter(`---
name: character-card-writing
description: Writes cards.
metadata:
  version: "1.0"
  author: Muratcan
---
body
`);
  assert.ok(parsed);
  assert.deepEqual(parsed.entries[2], { key: "metadata", value: { version: "1.0", author: "Muratcan" } });
});

test("parseSkillFrontmatter splits inline lists only on commas outside quotes", () => {
  const parsed = parseSkillFrontmatter(`---
name: demo
description: Demo.
tags: ["a, b", 'c,d', plain]
---
body
`);
  assert.ok(parsed);
  assert.deepEqual(parsed.entries[2], { key: "tags", value: ["a, b", "c,d", "plain"] });
});

test("parseSkillFrontmatter supports folded and literal block scalars", () => {
  const parsed = parseSkillFrontmatter(`---
name: demo
description: >-
  A long description
  folded onto one line.
notes: |
  line one
  line two
---
body
`);
  assert.ok(parsed);
  assert.equal(parsed.entries[1].value, "A long description folded onto one line.");
  assert.equal(parsed.entries[2].value, "line one\nline two");
});

test("parseSkillFrontmatter returns null without a frontmatter block", () => {
  assert.equal(parseSkillFrontmatter("# Just markdown\n\ntext\n"), null);
  assert.equal(parseSkillFrontmatter("---\nname: unclosed\n"), null);
});

test("parseSkillFrontmatter keeps disable-model-invocation as a scalar", () => {
  const parsed = parseSkillFrontmatter(`---
name: demo
description: Demo.
disable-model-invocation: true
---
body
`);
  assert.ok(parsed);
  assert.deepEqual(parsed.entries[2], { key: "disable-model-invocation", value: "true" });
});