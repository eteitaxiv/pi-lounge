import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SessionScanner } from "./scan.ts";

function line(obj: any): string {
  return JSON.stringify(obj) + "\n";
}

async function makeStore(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "lounge-sessions-"));
  const dir = join(root, "--tmp-project--");
  await mkdir(dir, { recursive: true });
  const file = join(dir, "2026-01-01T00-00-00-000Z_s1.jsonl");
  const content =
    line({ type: "session", version: 3, id: "s1", timestamp: "2026-01-01T00:00:00.000Z", cwd: "/tmp/project" }) +
    line({
      type: "message",
      id: "e1",
      parentId: null,
      timestamp: "2026-01-01T00:00:01.000Z",
      message: { role: "user", content: "Tell me about my G-Shock watches", timestamp: 1 },
    }) +
    line({
      type: "message",
      id: "e2",
      parentId: "e1",
      timestamp: "2026-01-01T00:00:02.000Z",
      message: {
        role: "assistant",
        content: [{ type: "text", text: "Your daily is the GM-H5600 square." }],
        timestamp: 2,
      },
    });
  await writeFile(file, content);
  return root;
}

test("search finds user and assistant text with role and snippet", async () => {
  const root = await makeStore();
  try {
    const scanner = new SessionScanner(root);
    const userHits = await scanner.search("g-shock");
    const userHit = userHits.find((h) => h.role === "user");
    assert.ok(userHit, "expected a user-text hit");
    assert.match(userHit.snippet, /G-Shock/);
    assert.equal(userHit.title, "Tell me about my G-Shock watches");

    const asstHits = await scanner.search("GM-H5600");
    assert.equal(asstHits.length, 1);
    assert.equal(asstHits[0].role, "assistant");
    assert.match(asstHits[0].snippet, /GM-H5600/);

    assert.deepEqual(await scanner.search("no-such-thing"), []);
    assert.deepEqual(await scanner.search("   "), []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("rename appends a session_info entry and updates the title", async () => {
  const root = await makeStore();
  try {
    const scanner = new SessionScanner(root);
    const before = await scanner.list();
    const file = before[0].file;
    assert.equal(before[0].title, "Tell me about my G-Shock watches");

    const ok = await scanner.rename(file, "Renamed by test");
    assert.equal(ok, true);

    const after = await scanner.list();
    assert.equal(after[0].title, "Renamed by test");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("search matches titles too", async () => {
  const root = await makeStore();
  try {
    const scanner = new SessionScanner(root);
    const hits = await scanner.search("tell me about");
    assert.equal(hits[0].role, "title");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});