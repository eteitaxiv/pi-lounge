import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { deletePath, makeDir, movePath, safeTarget, uploadFile, writeTextFile } from "./ops.ts";

async function withHomeTmp(fn: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(homedir(), ".lounge-fs-test-"));
  try {
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("safeTarget refuses paths outside home and credential/state dirs", () => {
  assert.throws(() => safeTarget("/tmp/anything"), /outside your home/);
  assert.throws(() => safeTarget("~/.ssh/id_rsa"), /credentials or app state/);
  assert.throws(() => safeTarget("~/.pi/agent/x"), /credentials or app state/);
  assert.throws(() => safeTarget("~"), /outside your home/);
  assert.equal(safeTarget("~/Workspace/ok.txt"), join(homedir(), "Workspace/ok.txt"));
});

test("mkdir, upload, move and delete roundtrip inside home", async () => {
  await withHomeTmp(async (dir) => {
    const sub = await makeDir(join(dir, "sub"));
    assert.equal(sub, join(dir, "sub"));

    const up = await uploadFile(dir, "hello.txt", Buffer.from("hello lounge").toString("base64"));
    assert.equal(up.bytes, 12);
    assert.equal(await readFile(up.path, "utf8"), "hello lounge");

    const moved = await movePath(up.path, join(dir, "sub", "hello.txt"));
    assert.equal(moved.to, join(dir, "sub", "hello.txt"));
    assert.equal(await readFile(moved.to, "utf8"), "hello lounge");

    await assert.rejects(() => deletePath(sub, false), /Confirm/);
    const del = await deletePath(sub, true);
    assert.equal(del.wasDir, true);
  });
});

test("upload rejects traversal-ish names and empty payloads", async () => {
  await withHomeTmp(async (dir) => {
    await assert.rejects(() => uploadFile(dir, "..", "aGk="), /Invalid file name/);
    await assert.rejects(() => uploadFile(dir, "empty.txt", ""), /Empty upload/);
  });
});

test("text files can be created, saved, and protected from accidental overwrite", async () => {
  await withHomeTmp(async (dir) => {
    const path = join(dir, "notes.md");
    const created = await writeTextFile(path, "# Hello", { createOnly: true });
    assert.equal(created.path, path);
    assert.equal(await readFile(path, "utf8"), "# Hello");

    await assert.rejects(() => writeTextFile(path, "clobber", { createOnly: true }), /already exists/);
    assert.equal(await readFile(path, "utf8"), "# Hello");

    const saved = await writeTextFile(path, "# Updated");
    assert.equal(saved.bytes, Buffer.byteLength("# Updated"));
    assert.equal(await readFile(path, "utf8"), "# Updated");
  });
});