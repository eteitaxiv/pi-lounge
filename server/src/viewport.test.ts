import assert from "node:assert/strict";
import { test } from "node:test";
import { keyboardInset } from "../../web/src/viewport.ts";

test("mobile viewport: no editable focus means no keyboard padding", () => {
  assert.equal(keyboardInset(844, 500, 0, false), 0);
});

test("mobile viewport: iOS-style visual-only keyboard resize becomes bottom inset", () => {
  assert.equal(keyboardInset(844, 500, 0, true), 344);
});

test("mobile viewport: visual viewport offset is not counted as keyboard", () => {
  assert.equal(keyboardInset(844, 500, 40, true), 304);
  assert.equal(keyboardInset(844, 844, 100, true), 0);
});

test("mobile viewport: resized layout viewport and browser chrome need no fallback", () => {
  assert.equal(keyboardInset(500, 500, 0, true), 0);
  assert.equal(keyboardInset(844, 800, 0, true), 0);
});

test("mobile viewport: invalid negative occlusion is clamped", () => {
  assert.equal(keyboardInset(500, 600, 0, true), 0);
});
