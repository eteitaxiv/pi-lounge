import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

async function freshModule() {
  return import(`./store.ts?test=${Date.now()}-${Math.random()}`);
}

async function withTempConfig(fn: (file: string, mod: any) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "lounge-sampler-"));
  const file = join(dir, "sampler-enforcer.json");
  process.env.PI_SAMPLER_ENFORCER_CONFIG = file;
  try {
    await fn(file, await freshModule());
  } finally {
    delete process.env.PI_SAMPLER_ENFORCER_CONFIG;
    await rm(dir, { recursive: true, force: true });
  }
}

test("sampler defaults when the file is missing", async () => {
  await withTempConfig(async (_file, mod) => {
    assert.deepEqual(await mod.readSamplerConfig(), { topP: 0.95, temperature: 0.8 });
    assert.equal(mod.samplerConfigPath(), process.env.PI_SAMPLER_ENFORCER_CONFIG);
  });
});

test("sampler config round-trips and clamps to 0..1", async () => {
  await withTempConfig(async (file, mod) => {
    const saved = await mod.writeSamplerConfig({ topP: 1.7, temperature: -0.2 });
    assert.deepEqual(saved, { topP: 1, temperature: 0 });
    assert.deepEqual(await mod.readSamplerConfig(), { topP: 1, temperature: 0 });
    assert.deepEqual(JSON.parse(await readFile(file, "utf8")), { topP: 1, temperature: 0 });
  });
});

test("bad JSON and bad values fall back to defaults", async () => {
  await withTempConfig(async (file, mod) => {
    await writeFile(file, "{nope");
    assert.deepEqual(await mod.readSamplerConfig(), { topP: 0.95, temperature: 0.8 });
    await writeFile(file, JSON.stringify({ topP: "hot", temperature: null }));
    assert.deepEqual(await mod.readSamplerConfig(), { topP: 0.95, temperature: 0.8 });
    await writeFile(file, JSON.stringify([1, 2]));
    assert.deepEqual(await mod.readSamplerConfig(), { topP: 0.95, temperature: 0.8 });
  });
});

test("normalize keeps finite numbers and clamps them", async () => {
  await withTempConfig(async (_file, mod) => {
    assert.deepEqual(mod.normalizeSamplerConfig({ topP: 0.5, temperature: 0.25 }), {
      topP: 0.5,
      temperature: 0.25,
    });
    assert.deepEqual(mod.normalizeSamplerConfig({ topP: Number.NaN, temperature: 2 }), {
      topP: 0.95,
      temperature: 1,
    });
  });
});