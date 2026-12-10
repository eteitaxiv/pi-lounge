/**
 * Rewrite a markdown image source to something the browser can load.
 *
 * Web and embedded sources pass through untouched. Local paths go through
 * the file API: `~/` and `file://` prefixes are stripped, and a relative
 * path is resolved against `base` — the workspace of the chat on screen, or
 * the folder of the file being previewed — rather than against the server
 * process's own working directory.
 */
export function imageSrc(src: string, base?: string | null): string {
  if (/^(https?:|data:|blob:)/.test(src)) return src;
  let path = src.replace(/^file:\/\//, "");
  if (path.startsWith("~/")) path = path.slice(2);
  else if (path && !path.startsWith("/") && !path.startsWith("~") && base) {
    path = `${base.replace(/\/+$/, "")}/${path.replace(/^\.\//, "")}`;
  }
  return `/api/fs?path=${encodeURIComponent(path)}`;
}

/** Display a filesystem path with the user's home shortened to ~. */
export function tildePath(p: string): string {
  return p.replace(/^\/home\/[^/]+/, "~").replace(/^\/Users\/[^/]+/, "~");
}

/**
 * Format a path as an @-mention the agent can read back unambiguously.
 * Paths with whitespace (or quotes) are wrapped the way pi-web does it:
 * `@"roleplaying/presets/Chatfill v3.1 Test.json"`.
 */
export function fileMention(path: string, isDir = false): string {
  const clean = isDir ? `${path.replace(/\/+$/, "")}/` : path;
  return /[\s"]/.test(clean) ? `@"${clean}"` : `@${clean}`;
}
