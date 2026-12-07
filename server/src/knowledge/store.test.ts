import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  KnowledgeError,
  countWords,
  deleteKnowledge,
  listFiles,
  moveKnowledge,
  normalizeRel,
  readKnowledge,
  searchFiles,
  writeKnowledge,
} from "./store.ts";

async function withRoot(fn: (root: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "lounge-know-"));
  try {
    await fn(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("normalizeRel enforces relative paths, depth and .md", () => {
  assert.equal(normalizeRel("music/baroque"), "music/baroque.md");
  assert.equal(normalizeRel("./music/baroque.md"), "music/baroque.md");
  assert.throws(() => normalizeRel("/etc/passwd"), KnowledgeError);
  assert.throws(() => normalizeRel("a/b/c/d/e.md"), KnowledgeError);
  assert.throws(() => normalizeRel("../escape.md"), KnowledgeError);
  assert.throws(() => normalizeRel("bad name/x.md"), KnowledgeError);
});

test("countWords counts whitespace-separated tokens", () => {
  assert.equal(countWords(""), 0);
  assert.equal(countWords("  one\ntwo\tthree  "), 3);
});

test("write/read/search/move/delete roundtrip", async () => {
  await withRoot(async (root) => {
    const w = await writeKnowledge(root, "music/baroque.md", "# Baroque\n\nBach and gamba.\n");
    assert.equal(w.created, true);
    assert.equal(w.words, 5);

    const r = await readKnowledge(root, "music/baroque.md");
    assert.equal(r.title, "Baroque");
    assert.match(r.content, /gamba/);

    const files = await listFiles(root);
    assert.deepEqual(files.map((f) => f.rel), ["music/baroque.md"]);

    const hits = await searchFiles(root, "gamba");
    assert.equal(hits.hits.length, 1);
    assert.equal(hits.hits[0].rel, "music/baroque.md");
    assert.equal(hits.hits[0].line, 3);

    const moved = await moveKnowledge(root, "music/baroque.md", "music/early.md");
    assert.equal(moved.to, "music/early.md");
    assert.deepEqual((await listFiles(root)).map((f) => f.rel), ["music/early.md"]);

    const del = await deleteKnowledge(root, "music/early.md", false);
    assert.equal(del.wasDir, false);
    assert.deepEqual(await listFiles(root), []);
  });
});

test("hard word cap refuses over-limit writes and empty files", async () => {
  await withRoot(async (root) => {
    const big = "# Big\n\n" + Array(1001).fill("word").join(" ");
    await assert.rejects(() => writeKnowledge(root, "big.md", big), /hard limit/);
    await assert.rejects(() => writeKnowledge(root, "empty.md", "   "), /empty/);
    assert.deepEqual(await listFiles(root), []);
  });
});

test("directory delete needs confirm", async () => {
  await withRoot(async (root) => {
    await writeKnowledge(root, "cat/a.md", "# A\n\nalpha");
    await assert.rejects(() => deleteKnowledge(root, "cat", false), /Confirm/);
    const res = await deleteKnowledge(root, "cat", true);
    assert.equal(res.wasDir, true);
    assert.equal(res.files, 1);
    assert.deepEqual(await listFiles(root), []);
  });
});