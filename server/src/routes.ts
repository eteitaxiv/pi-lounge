import type { FastifyInstance } from "fastify";
import { readFile, readdir, stat } from "node:fs/promises";
import { join, resolve, extname, isAbsolute } from "node:path";
import { homedir } from "node:os";
import type { SessionScanner } from "./sessions/scan.ts";

const MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".json": "application/json",
  ".html": "text/html; charset=utf-8",
};

function expand(p: string): string {
  if (p.startsWith("~")) return join(homedir(), p.slice(1));
  if (!isAbsolute(p)) return resolve(p);
  return p;
}

export function registerRoutes(app: FastifyInstance, scanner: SessionScanner) {
  // --- Sessions (pi's store is the only truth) ---
  app.get("/api/sessions", async () => {
    return { sessions: await scanner.list() };
  });

  app.get("/api/session", async (req, reply) => {
    const file = (req.query as any)?.file;
    if (typeof file !== "string" || !file.endsWith(".jsonl")) {
      return reply.code(400).send({ error: "file query param required" });
    }
    const data = await scanner.read(expand(file));
    if (!data) return reply.code(404).send({ error: "session not found" });
    return data;
  });

  app.delete("/api/session", async (req, reply) => {
    const file = (req.query as any)?.file;
    if (typeof file !== "string" || !file.endsWith(".jsonl")) {
      return reply.code(400).send({ error: "file query param required" });
    }
    const full = expand(file);
    // Guard: only delete inside pi's session store.
    if (!full.startsWith(scanner.root)) {
      return reply.code(403).send({ error: "outside session store" });
    }
    const ok = await scanner.delete(full);
    if (!ok) return reply.code(404).send({ error: "session not found" });
    return { ok: true };
  });

  // --- Workspace files (bookshelf, not cockpit) ---
  app.get("/api/fs", async (req, reply) => {
    const raw = (req.query as any)?.path;
    const dir = expand(typeof raw === "string" && raw ? raw : homedir());
    const st = await stat(dir).catch(() => null);
    if (!st) return reply.code(404).send({ error: "not found" });
    if (st.isFile()) {
      const ext = extname(dir).toLowerCase();
      const mime = MIME[ext] ?? "application/octet-stream";
      const buf = await readFile(dir);
      if (mime.startsWith("text/") || mime === "image/svg+xml" || ext === ".md" || ext === ".json") {
        return reply.type(mime).send(buf.toString("utf-8"));
      }
      return reply.type(mime).send(buf);
    }
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    const items = entries
      .filter((e) => !e.name.startsWith("."))
      .map((e) => ({
        name: e.name,
        path: join(dir, e.name),
        dir: e.isDirectory(),
      }))
      .sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1));
    return { path: dir, items };
  });
}
