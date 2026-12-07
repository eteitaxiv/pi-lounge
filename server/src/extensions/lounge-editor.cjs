#!/usr/bin/env node
/**
 * $VISUAL/$EDITOR shim for Lounge's pi children.
 *
 * Extensions like pi-token-burden open files with spawnSync(editor, {stdio:
 * "inherit"}). In RPC mode that would dump terminal escapes into the JSONL
 * protocol stream. Instead, record the requested file in the bridge dir;
 * the bridge turns it into a read-only screen for the browser.
 */
const fs = require("node:fs");
const path = require("node:path");

const dir = process.env.LOUNGE_BRIDGE_DIR;
const file = process.argv.length >= 3 ? process.argv[process.argv.length - 1] : null;
if (dir && file) {
  try {
    const id = `editor-request-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ path: file, ts: Date.now() }));
  } catch {
    /* best effort */
  }
}