import assert from "node:assert/strict";
import { test } from "node:test";
import { LineSplitter } from "./framing.ts";

test("splits on LF and handles chunk boundaries", () => {
  const s = new LineSplitter();
  assert.deepEqual(s.push(Buffer.from('{"a":1}\n{"b":')), ['{"a":1}']);
  assert.deepEqual(s.push(Buffer.from('2}\n')), ['{"b":2}']);
  assert.equal(s.flush(), null);
});

test("does NOT split on U+2028 or U+2029 (the readline trap)", () => {
  // U+2028 = E2 80 A8, U+2029 = E2 80 A9 — both valid inside JSON strings.
  const payload = '{"text":"a\u2028b\u2029c"}\n{"next":true}\n';
  const s = new LineSplitter();
  const lines = s.push(Buffer.from(payload, "utf-8"));
  assert.equal(lines.length, 2);
  assert.deepEqual(JSON.parse(lines[0]), { text: "a\u2028b\u2029c" });
  assert.deepEqual(JSON.parse(lines[1]), { next: true });
});

test("strips optional CR before LF (CRLF input)", () => {
  const s = new LineSplitter();
  assert.deepEqual(s.push(Buffer.from('{"a":1}\r\n')), ['{"a":1}']);
});

test("flush returns a trailing partial line", () => {
  const s = new LineSplitter();
  assert.deepEqual(s.push(Buffer.from("hello\nworld")), ["hello"]);
  assert.equal(s.flush(), "world");
  assert.equal(s.flush(), null);
});

test("handles chunk split inside a multi-byte UTF-8 char", () => {
  const s = new LineSplitter();
  const bytes = Buffer.from("é\n", "utf-8"); // C3 A9 0A
  assert.deepEqual(s.push(bytes.subarray(0, 1)), []);
  assert.deepEqual(s.push(bytes.subarray(1)), ["é"]);
});
