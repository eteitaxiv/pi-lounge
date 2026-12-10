import assert from "node:assert/strict";
import { test } from "node:test";
import { imageSrc } from "../../web/src/paths.ts";

const fileApi = (path: string) => `/api/fs?path=${encodeURIComponent(path)}`;

test("remote and embedded image sources pass through", () => {
  for (const src of [
    "https://example.com/a.png",
    "http://example.com/b.jpg",
    "data:image/png;base64,AAAA",
    "blob:http://localhost/id",
  ]) {
    assert.equal(imageSrc(src, "/home/gerge/Workspace"), src, src);
    assert.equal(imageSrc(src), src, src);
  }
});

test("absolute, home-relative and file:// paths reach the file API unchanged", () => {
  assert.equal(imageSrc("/home/gerge/Workspace/images/a.png"), fileApi("/home/gerge/Workspace/images/a.png"));
  assert.equal(imageSrc("~/Workspace/images/a.png"), fileApi("Workspace/images/a.png"));
  assert.equal(imageSrc("file:///home/gerge/Workspace/images/a.png"), fileApi("/home/gerge/Workspace/images/a.png"));
});

test("relative paths resolve against the base folder, not the server cwd", () => {
  assert.equal(imageSrc("images/a.png", "/home/gerge/Workspace"), fileApi("/home/gerge/Workspace/images/a.png"));
  assert.equal(imageSrc("./images/a.png", "/home/gerge/Workspace/"), fileApi("/home/gerge/Workspace/images/a.png"));
  // A tilde path ignores the base; without a base a relative path is left alone.
  assert.equal(imageSrc("~/.local/x.png", "/home/gerge/Workspace"), fileApi(".local/x.png"));
  assert.equal(imageSrc("images/a.png"), fileApi("images/a.png"));
  assert.equal(imageSrc("images/a.png", null), fileApi("images/a.png"));
});
