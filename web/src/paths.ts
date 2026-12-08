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
