/** Display a filesystem path with the user's home shortened to ~. */
export function tildePath(p: string): string {
  return p.replace(/^\/home\/[^/]+/, "~").replace(/^\/Users\/[^/]+/, "~");
}