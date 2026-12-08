import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

async function freshModule() {
  return import(`./store.ts?test=${Date.now()}-${Math.random()}`);
}

test("titles config defaults when the file is missing", async () => {
  const dir = await mkdtemp(join(tmpdir(), "lounge-titles-"));
  process.env.PI_TITLES_CONFIG = join(dir, "titles.json");
  try {
    const mod = await freshModule();
    assert.deepEqual(await mod.readTitlesConfig(), { auto: true, model: null });
    assert.equal(mod.titlesConfigPath(), process.env.PI_TITLES_CONFIG);
  } finally {
    delete process.env.PI_TITLES_CONFIG;
    await rm(dir, { recursive: true, force: true });
  }
});

test("titles config round-trips atomically", async () => {
  const dir = await mkdtemp(join(tmpdir(), "lounge-titles-"));
  const file = join(dir, "titles.json");
  process.env.PI_TITLES_CONFIG = file;
  try {
    const mod = await freshModule();
    await mod.writeTitlesConfig({ auto: false, model: "gomodel/deepseek-flash-latest" });
    assert.deepEqual(await mod.readTitlesConfig(), {
      auto: false,
      model: "gomodel/deepseek-flash-latest",
    });
    assert.deepEqual(JSON.parse(await readFile(file, "utf8")), {
      auto: false,
      model: "gomodel/deepseek-flash-latest",
    });
  } finally {
    delete process.env.PI_TITLES_CONFIG;
    await rm(dir, { recursive: true, force: true });
  }
});

test("an invalid stored model reads as null, and bad JSON falls back to defaults", async () => {
  const dir = await mkdtemp(join(tmpdir(), "lounge-titles-"));
  const file = join(dir, "titles.json");
  process.env.PI_TITLES_CONFIG = file;
  try {
    const mod = await freshModule();
    await writeFile(file, JSON.stringify({ auto: false, model: "not-a-ref" }));
    assert.deepEqual(await mod.readTitlesConfig(), { auto: false, model: null });
    await writeFile(file, "{nope");
    assert.deepEqual(await mod.readTitlesConfig(), { auto: true, model: null });
  } finally {
    delete process.env.PI_TITLES_CONFIG;
    await rm(dir, { recursive: true, force: true });
  }
});

test("validateTitleModelRef accepts provider/model-id only", async () => {
  const mod = await freshModule();
  assert.equal(mod.validateTitleModelRef("gomodel/deepseek-flash-latest"), undefined);
  assert.match(mod.validateTitleModelRef("nope"), /provider\/model-id/);
  assert.match(mod.validateTitleModelRef("a/b/c"), /provider\/model-id/);
  assert.match(mod.validateTitleModelRef("/model"), /provider\/model-id/);
  assert.match(mod.validateTitleModelRef("provider/"), /provider\/model-id/);
});

test("readTitleOverride returns the newest override on the active branch", async () => {
  const mod = await freshModule();
  const entries = [
    { id: "1", parentId: null, type: "custom", customType: "other", data: { auto: false } },
    { id: "2", parentId: "1", type: "custom", customType: "pi-ete-titles", data: { auto: false } },
    { id: "3", parentId: "2", type: "message" },
    { id: "4", parentId: "3", type: "custom", customType: "pi-ete-titles", data: {} },
  ];
  assert.deepEqual(mod.readTitleOverride(entries, "4"), {});
  assert.deepEqual(mod.readTitleOverride(entries, "3"), { auto: false });
  assert.equal(mod.readTitleOverride(entries, "1"), undefined);
  assert.deepEqual(mod.readTitleOverride(entries), {});
});

test("effectiveTitleAuto lets the chat override win over the global default", async () => {
  const mod = await freshModule();
  assert.equal(mod.effectiveTitleAuto({ auto: true, model: null }, undefined), true);
  assert.equal(mod.effectiveTitleAuto({ auto: true, model: null }, { auto: false }), false);
  assert.equal(mod.effectiveTitleAuto({ auto: false, model: null }, {}), false);
  assert.equal(mod.effectiveTitleAuto({ auto: false, model: null }, { auto: true }), true);
});