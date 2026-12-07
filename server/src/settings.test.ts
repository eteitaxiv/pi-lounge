import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("settings persist default workspace and merge ui prefs", async () => {
  const dir = await mkdtemp(join(tmpdir(), "lounge-settings-"));
  process.env.LOUNGE_SETTINGS = join(dir, "settings.json");
  try {
    const mod = await import(`./settings.ts?test=${Date.now()}`);
    await mod.updateSettings({ defaultWorkspace: "/tmp/ws", ui: { notesOpen: true } });
    const loaded = await mod.loadSettings();
    assert.equal(loaded.defaultWorkspace, "/tmp/ws");
    assert.deepEqual(loaded.ui, { notesOpen: true });

    await mod.updateSettings({ ui: { ...loaded.ui, toolsOpen: true } });
    assert.deepEqual(mod.getSettings().ui, { notesOpen: true, toolsOpen: true });
  } finally {
    delete process.env.LOUNGE_SETTINGS;
    await rm(dir, { recursive: true, force: true });
  }
});