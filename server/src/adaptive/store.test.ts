import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

async function freshModule() {
  return import(`./store.ts?test=${Date.now()}-${Math.random()}`);
}

async function withTempConfig(fn: (file: string, mod: any) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "lounge-adaptive-"));
  const file = join(dir, "pi-adaptive-reasoning.json");
  process.env.PI_ADAPTIVE_REASONING_CONFIG = file;
  try {
    await fn(file, await freshModule());
  } finally {
    delete process.env.PI_ADAPTIVE_REASONING_CONFIG;
    await rm(dir, { recursive: true, force: true });
  }
}

test("adaptive config defaults when the file is missing", async () => {
  await withTempConfig(async (_file, mod) => {
    const config = await mod.readAdaptiveConfig();
    assert.deepEqual(config, mod.DEFAULT_ADAPTIVE_CONFIG);
    assert.equal(mod.adaptiveConfigPath(), process.env.PI_ADAPTIVE_REASONING_CONFIG);
  });
});

test("adaptive config round-trips and normalizes levels", async () => {
  await withTempConfig(async (file, mod) => {
    await mod.writeAdaptiveConfig({
      enabled: true,
      scope: "all",
      targetLevels: ["none", "high", "high", "bogus"],
      protectedLevels: ["off"],
      source: { type: "classifier", provider: "neuralwatt", model: "bison-1" },
      timeoutMs: 5000,
    });
    const config = await mod.readAdaptiveConfig();
    assert.equal(config.enabled, true);
    assert.equal(config.scope, "all");
    assert.deepEqual(config.targetLevels, ["off", "high"]);
    assert.deepEqual(config.protectedLevels, ["off"]);
    assert.deepEqual(config.source, {
      type: "classifier",
      provider: "neuralwatt",
      model: "bison-1",
      apiKey: undefined,
      baseUrl: undefined,
    });
    const raw = JSON.parse(await readFile(file, "utf8"));
    assert.equal(raw.version, 1);
    assert.equal(raw.timeoutMs, 5000);
  });
});

test("bad JSON and non-object config fall back to defaults", async () => {
  await withTempConfig(async (file, mod) => {
    await writeFile(file, "{nope");
    assert.deepEqual(await mod.readAdaptiveConfig(), mod.DEFAULT_ADAPTIVE_CONFIG);
    await writeFile(file, "[1,2,3]");
    assert.deepEqual(await mod.readAdaptiveConfig(), mod.DEFAULT_ADAPTIVE_CONFIG);
  });
});

test("validation catches overlap, missing source identity, bad URL and bounds", async () => {
  await withTempConfig(async (_file, mod) => {
    const base = mod.normalizeAdaptiveConfig({});
    assert.deepEqual(mod.validateAdaptiveConfig(base), []);

    const overlap = mod.normalizeAdaptiveConfig({
      targetLevels: ["low", "high"],
      protectedLevels: ["high"],
    });
    assert.match(mod.validateAdaptiveConfig(overlap).join(" "), /overlap/);

    const noTargets = mod.normalizeAdaptiveConfig({ targetLevels: [] });
    assert.match(mod.validateAdaptiveConfig(noTargets).join(" "), /at least one target/);

    const noIdentity = mod.normalizeAdaptiveConfig({ source: { type: "classifier" } });
    assert.match(mod.validateAdaptiveConfig(noIdentity).join(" "), /provider and model/);

    const badUrl = mod.normalizeAdaptiveConfig({
      source: { type: "current", baseUrl: "ftp://example.com" },
    });
    assert.match(mod.validateAdaptiveConfig(badUrl).join(" "), /http or https/);

    const badTimeout = mod.normalizeAdaptiveConfig({ timeoutMs: 50 });
    assert.match(mod.validateAdaptiveConfig(badTimeout).join(" "), /Timeout/);

    const badPrompt = mod.normalizeAdaptiveConfig({ maxPromptChars: 500 });
    assert.match(mod.validateAdaptiveConfig(badPrompt).join(" "), /Prompt limit/);
  });
});

test("public config never carries the API key, and masking works", async () => {
  await withTempConfig(async (_file, mod) => {
    const config = mod.normalizeAdaptiveConfig({
      source: { type: "chat", provider: "p", model: "m", apiKey: "sk-1234567890abcd" },
    });
    const pub = mod.publicAdaptiveConfig(config);
    assert.equal(pub.source.apiKey, undefined);
    assert.equal(pub.source.provider, "p");
    assert.equal(mod.maskKey(config.source.apiKey), "sk-1…abcd");
    assert.equal(mod.maskKey(undefined), "not set (use pi credentials)");
    assert.equal(mod.maskKey("short"), "sh…rt");
  });
});

test("source patches keep overrides on same identity and drop them on a switch", async () => {
  await withTempConfig(async (_file, mod) => {
    const current = {
      type: "classifier",
      provider: "neuralwatt",
      model: "bison-1",
      apiKey: "secret",
      baseUrl: "https://example.com/v1/",
    };
    const same = mod.applySourcePatch(current, { type: "classifier" }, undefined);
    assert.equal(same.apiKey, "secret");
    assert.equal(same.baseUrl, "https://example.com/v1");

    const switched = mod.applySourcePatch(current, { type: "chat", provider: "p", model: "m" }, undefined);
    assert.equal(switched.apiKey, undefined);
    assert.equal(switched.baseUrl, undefined);

    const explicit = mod.applySourcePatch(current, { baseUrl: "" }, "new-key");
    assert.equal(explicit.apiKey, "new-key");
    assert.equal(explicit.baseUrl, undefined);

    const cleared = mod.applySourcePatch(current, {}, null);
    assert.equal(cleared.apiKey, undefined);

    const toCurrent = mod.applySourcePatch(current, { type: "current" }, undefined);
    assert.equal(toCurrent.type, "current");
    assert.equal(toCurrent.provider, undefined);
    assert.equal(toCurrent.model, undefined);
    assert.equal(toCurrent.apiKey, undefined);
  });
});

test("write preserves the stored API key when the patch omits it", async () => {
  await withTempConfig(async (_file, mod) => {
    await mod.writeAdaptiveConfig({
      source: { type: "classifier", provider: "p", model: "m", apiKey: "keep-me" },
    });
    const next = await mod.writeAdaptiveConfig({ enabled: true });
    assert.equal(next.source.apiKey, "keep-me");
  });
});