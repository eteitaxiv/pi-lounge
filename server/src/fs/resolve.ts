/**
 * Recover an abbreviated local image path.
 *
 * Generated files carry long names
 * (`20261210-114504_krea-2-turbo_2-3-portrait-photograph-of-a-confident.png`),
 * and models routinely shorten the slug when they embed the path in Markdown
 * (`…_2-3-portrait.png`). When the exact file is missing, look for exactly
 * one image in the same folder whose name extends the requested stem; an
 * ambiguous or non-image request stays a 404.
 */
import { readdir } from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";

const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".bmp", ".svg"]);

/** Below this, a stem is too generic to trust as an abbreviation. */
const MIN_STEM = 8;

export function hasImageExtension(name: string): boolean {
  return IMAGE_EXTENSIONS.has(extname(name).toLowerCase());
}

/**
 * The unique image next to `missingPath` whose name starts with the requested
 * stem, or null when the request is not an image, the stem is too short, the
 * folder is unreadable, or more than one file would match.
 */
export async function resolveImageSibling(missingPath: string): Promise<string | null> {
  const requested = basename(missingPath);
  if (!hasImageExtension(requested)) return null;
  const stem = requested.slice(0, requested.length - extname(requested).length);
  if (stem.length < MIN_STEM) return null;
  const dir = dirname(missingPath);
  const entries = await readdir(dir).catch(() => null);
  if (!entries) return null;
  const wanted = stem.toLowerCase();
  const matches = entries.filter(
    (name) => name !== requested && hasImageExtension(name) && name.toLowerCase().startsWith(wanted),
  );
  return matches.length === 1 ? join(dir, matches[0]) : null;
}
