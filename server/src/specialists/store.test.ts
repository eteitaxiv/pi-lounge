import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

async function freshModule() {
  return import(`./store.ts?test=${Date.now()}-${Math.random()}`);
}

async function withAgentsDir(fn: (dir: string, mod: any) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "lounge-specialists-"));
  process.env.PI_SPECIALISTS_AGENTS_DIR = dir;
  try {
    await fn(dir, await freshModule());
  } finally {
    delete process.env.PI_SPECIALISTS_AGENTS_DIR;
    await rm(dir, { recursive: true, force: true });
  }
}

const VALID = `---
name: quill
description: Long-form essayist
tools: read, write, web_search
model: neuralwatt/ergo
thinking: high
outputMaxBytes: 20000
---

You are Quill. Write essays.
`;

test("list parses valid definitions and reports invalid ones", async () => {
  await withAgentsDir(async (dir, mod) => {
    await writeFile(join(dir, "quill.md"), VALID);
    await writeFile(join(dir, "broken.md"), "no frontmatter here");
    await writeFile(
      join(dir, "nodesc.md"),
      `---\nname: nodesc\n---\n\nBody text.\n`,
    );
    await writeFile(
      join(dir, "badname.md"),
      `---\nname: 9bad\ndescription: Nope\n---\n\nBody.\n`,
    );
    await writeFile(
      join(dir, "zzdup.md"),
      `---\nname: quill\ndescription: Duplicate\n---\n\nBody.\n`,
    );
    await writeFile(join(dir, "notes.txt"), "ignored");

    const { dir: resolved, specialists } = await mod.listSpecialists();
    assert.equal(resolved, dir);
    const byFile = new Map<string, any>(specialists.map((s: any) => [s.file, s]));
    assert.equal(specialists.length, 5);

    const quill = byFile.get("quill.md");
    assert.equal(quill.valid, true);
    assert.equal(quill.name, "quill");
    assert.deepEqual(quill.tools, ["read", "write", "web_search"]);
    assert.equal(quill.model, "neuralwatt/ergo");
    assert.equal(quill.thinking, "high");
    assert.equal(quill.outputMaxBytes, 20000);
    assert.ok(quill.promptBytes > 0);

    assert.equal(byFile.get("broken.md").valid, false);
    assert.match(byFile.get("broken.md").error, /frontmatter/);
    assert.match(byFile.get("nodesc.md").error, /description/);
    assert.match(byFile.get("badname.md").error, /invalid name/);
    assert.match(byFile.get("zzdup.md").error, /duplicate/);
  });
});

test("read returns raw content plus parsed frontmatter and body", async () => {
  await withAgentsDir(async (dir, mod) => {
    await writeFile(join(dir, "quill.md"), VALID);
    const doc = await mod.readSpecialist("quill.md");
    assert.equal(doc.parsed, true);
    assert.equal(doc.data.name, "quill");
    assert.match(doc.body, /You are Quill/);
    assert.equal(doc.content, VALID);

    const raw = await mod.readSpecialist("broken.md").catch((e: Error) => e);
    assert.ok(raw instanceof Error);
  });
});

test("create writes a loadable definition and refuses duplicates", async () => {
  await withAgentsDir(async (dir, mod) => {
    const doc = await mod.saveSpecialist({
      name: "anvil",
      description: "Senior engineer",
      tools: "read, write, edit, bash",
      thinking: "high",
      outputMaxBytes: 20000,
      body: "You are Anvil.",
    });
    assert.equal(doc.file, "anvil.md");
    const text = await readFile(join(dir, "anvil.md"), "utf8");
    assert.match(text, /^---\nname: anvil\ndescription: Senior engineer\n/);
    assert.match(text, /tools: read, write, edit, bash/);
    assert.match(text, /thinking: high/);
    assert.match(text, /outputMaxBytes: 20000/);
    assert.match(text, /You are Anvil\./);

    const parsed = mod.parseAgentFile(text);
    assert.equal(parsed.data.name, "anvil");

    await assert.rejects(
      mod.saveSpecialist({ name: "anvil", description: "Again", body: "Body." }),
      /already exists/,
    );
    const overwritten = await mod.saveSpecialist({
      name: "anvil",
      description: "Again",
      body: "New body.",
      overwrite: true,
    });
    assert.equal(overwritten.data.description, "Again");
  });
});

test("create validates name, description, body, thinking and output cap", async () => {
  await withAgentsDir(async (_dir, mod) => {
    await assert.rejects(
      mod.saveSpecialist({ name: "9bad", description: "d", body: "b" }),
      /Name must start/,
    );
    await assert.rejects(
      mod.saveSpecialist({ name: "ok", description: "  ", body: "b" }),
      /Description/,
    );
    await assert.rejects(
      mod.saveSpecialist({ name: "ok", description: "d", body: "   " }),
      /body cannot be empty/,
    );
    await assert.rejects(
      mod.saveSpecialist({ name: "ok", description: "d", body: "b", thinking: "turbo" }),
      /Unknown thinking level/,
    );
    await assert.rejects(
      mod.saveSpecialist({ name: "ok", description: "d", body: "b", outputMaxBytes: 100 }),
      /at least 512/,
    );
  });
});

test("edit keeps the file name and updates content", async () => {
  await withAgentsDir(async (dir, mod) => {
    await writeFile(join(dir, "quill.md"), VALID);
    const doc = await mod.saveSpecialist({
      file: "quill.md",
      name: "quill",
      description: "Updated description",
      body: "Updated prompt.",
    });
    assert.equal(doc.file, "quill.md");
    const text = await readFile(join(dir, "quill.md"), "utf8");
    assert.match(text, /description: Updated description/);
    assert.match(text, /Updated prompt\./);
    assert.doesNotMatch(text, /tools:/);
  });
});

test("path traversal is refused for read, write and delete", async () => {
  await withAgentsDir(async (_dir, mod) => {
    await assert.rejects(mod.readSpecialist("../escape.md"), /Not a specialist file/);
    await assert.rejects(mod.readSpecialist(".hidden.md"), /Not a specialist file/);
    await assert.rejects(
      mod.saveSpecialist({ file: "../escape.md", name: "x", description: "d", body: "b" }),
      /Not a specialist file/,
    );
    await assert.rejects(mod.deleteSpecialist("../escape.md"), /Not a specialist file/);
    await assert.rejects(mod.deleteSpecialist("missing.md"), /not found/);
  });
});

test("delete removes a direct definition file", async () => {
  await withAgentsDir(async (dir, mod) => {
    await writeFile(join(dir, "quill.md"), VALID);
    const result = await mod.deleteSpecialist("quill.md");
    assert.equal(result.file, "quill.md");
    const { specialists } = await mod.listSpecialists();
    assert.equal(specialists.length, 0);
  });
});