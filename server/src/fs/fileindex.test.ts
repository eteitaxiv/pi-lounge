import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { listFiles, safeRoot, searchEntries } from "./fileindex.ts";

async function fixture(fn: (dir: string) => Promise<void>) {
  const dir = join(homedir(), `.lounge-index-test-${process.pid}`);
  await mkdir(join(dir, "roleplaying/presets"), { recursive: true });
  await mkdir(join(dir, "node_modules/junk"), { recursive: true });
  await writeFile(join(dir, "roleplaying/presets/Chatfill v3.1 Test.json"), "{}");
  await writeFile(join(dir, "roleplaying/presets/other.json"), "{}");
  await writeFile(join(dir, "notes.md"), "hi");
  await writeFile(join(dir, "node_modules/junk/index.js"), "");
  try {
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("safeRoot refuses paths outside home", () => {
  assert.throws(() => safeRoot("/tmp"), /limited to your home/);
  assert.equal(safeRoot("~/Workspace"), join(homedir(), "Workspace"));
});

test("listFiles walks the workspace and skips ignored directories", async () => {
  await fixture(async (dir) => {
    const listing = await listFiles(dir);
    assert.ok(listing.files.includes("notes.md"));
    assert.ok(listing.files.includes("roleplaying/presets/Chatfill v3.1 Test.json"));
    assert.ok(!listing.files.some((f) => f.includes("node_modules")));
    assert.equal(listing.truncated, false);
  });
});

test("searchEntries ranks basename matches and includes parent folders", async () => {
  await fixture(async (dir) => {
    const { files } = await listFiles(dir);
    const hits = searchEntries(files, "chatfill");
    assert.equal(hits[0].path, "roleplaying/presets/Chatfill v3.1 Test.json");
    const dirs = searchEntries(files, "presets");
    assert.ok(dirs.some((h) => h.isDir && h.path === "roleplaying/presets"));
    assert.deepEqual(searchEntries(files, "zzz-no-match"), []);
  });
});