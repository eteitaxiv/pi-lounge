import assert from "node:assert/strict";
import { test } from "node:test";
import { DraftStore, prependRecalledText, withoutSubmittedText, type DraftStorage } from "../../web/src/drafts.ts";

class MemoryStorage implements DraftStorage {
  private values = new Map<string, string>();
  get length() { return this.values.size; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

test("drafts survive a reload with text and reopening metadata", () => {
  const storage = new MemoryStorage();
  let now = 100;
  const store = new DraftStore(storage, () => now);
  store.save("chat-a", "A five-minute message", { cwd: "~/Workspace", title: "First" });
  now = 101;
  store.updateMeta("chat-a", { title: "Renamed", sessionFile: "/tmp/a.jsonl" });
  store.flush();

  const restored = new DraftStore(storage).get("chat-a");
  assert.equal(restored?.text, "A five-minute message");
  assert.equal(restored?.title, "Renamed");
  assert.equal(restored?.sessionFile, "/tmp/a.jsonl");
  assert.equal(restored?.updatedAt, 100, "metadata does not reorder the draft");
});

test("deleting a draft is immediate and a pending flush cannot resurrect it", () => {
  const storage = new MemoryStorage();
  const store = new DraftStore(storage);
  store.save("chat-a", "delete me");
  store.remove("chat-a");
  store.flush();
  assert.equal(new DraftStore(storage).get("chat-a"), null);
});

test("an empty save removes the stored draft", () => {
  const storage = new MemoryStorage();
  const store = new DraftStore(storage);
  store.save("chat-a", "accepted");
  store.flush();
  store.save("chat-a", "   ");
  store.flush();
  assert.equal(new DraftStore(storage).get("chat-a"), null);
});

test("moving an unsent new-chat draft preserves its text and metadata", () => {
  const storage = new MemoryStorage();
  const store = new DraftStore(storage);
  store.save("old", "carry this", { cwd: "~/Elsewhere" });
  store.move("old", "new");
  store.flush();
  const restored = new DraftStore(storage);
  assert.equal(restored.get("old"), null);
  assert.equal(restored.get("new")?.text, "carry this");
  assert.equal(restored.get("new")?.cwd, "~/Elsewhere");
});

test("acceptance removes only the submitted prefix", () => {
  assert.equal(withoutSubmittedText("submitted", "submitted"), "");
  assert.equal(withoutSubmittedText("submitted\n\nnew work", "submitted"), "new work");
  assert.equal(withoutSubmittedText("submitted and edited", "submitted"), " and edited");
  assert.equal(withoutSubmittedText("edited before submitting", "submitted"), "edited before submitting");
});

test("recalled steering goes before newer writing without overwriting it", () => {
  assert.equal(prependRecalledText("new work", "first\nsecond"), "first\nsecond\n\nnew work");
  assert.equal(prependRecalledText("", "first"), "first");
  assert.equal(prependRecalledText("new work", "  "), "new work");
});
