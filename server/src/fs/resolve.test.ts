import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hasImageExtension, resolveImageSibling } from "./resolve.ts";

const FULL = "20261210-114504_krea-2-turbo_2-3-portrait-photograph-of-a-confident.png";

async function withTmp(fn: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "lounge-resolve-"));
  try {
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("an abbreviated image name resolves to the unique image extending it", async () => {
  await withTmp(async (dir) => {
    await writeFile(join(dir, FULL), "png");
    await writeFile(join(dir, "notes.md"), "not an image");
    // The name the model wrote: the generated slug was cut short.
    assert.equal(await resolveImageSibling(join(dir, "20261210-114504_krea-2-turbo_2-3-portrait.png")), join(dir, FULL));
    // A wrong extension on an otherwise unambiguous name still finds it.
    assert.equal(await resolveImageSibling(join(dir, "20261210-114504_krea-2-turbo_2-3-portrait.jpg")), join(dir, FULL));
    // Only the requested folder is searched.
    await mkdir(join(dir, "sub"));
    assert.equal(await resolveImageSibling(join(dir, "sub", "20261210-114504_krea-2-turbo_2-3-portrait.png")), null);
  });
});

test("ambiguous, short and non-image requests stay unresolved", async () => {
  await withTmp(async (dir) => {
    await writeFile(join(dir, FULL), "png");
    await writeFile(join(dir, "20261210-114504_krea-2-turbo_2-3-portrait-v2.png"), "png");
    assert.equal(await resolveImageSibling(join(dir, "20261210-114504_krea-2-turbo_2-3-portrait.png")), null);

    await writeFile(join(dir, "render-final.png"), "png");
    assert.equal(await resolveImageSibling(join(dir, "render.png")), null, "stem too short to trust");

    await writeFile(join(dir, "20261210-114504_krea-2-turbo-report.pdf"), "pdf");
    assert.equal(await resolveImageSibling(join(dir, "20261210-114504_krea-2-turbo.pdf")), null, "not an image");

    assert.equal(await resolveImageSibling(join(dir, "missing-folder", "20261210-114504_krea-2-turbo.png")), null);
  });
});

test("hasImageExtension recognises the servable image types", () => {
  for (const name of ["a.png", "a.JPG", "a.webp", "a.avif", "a.svg"]) assert.equal(hasImageExtension(name), true, name);
  for (const name of ["a.pdf", "a.txt", "a", "a.png.md"]) assert.equal(hasImageExtension(name), false, name);
});
