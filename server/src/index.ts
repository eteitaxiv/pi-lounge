import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import fastifyWebsocket from "@fastify/websocket";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { ChatManager, defaultWorkspace } from "./chats/manager.ts";
import { SessionScanner } from "./sessions/scan.ts";
import { registerRoutes } from "./routes.ts";
import { registerWs } from "./ws.ts";
import { loadSettings } from "./settings.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const webDist = join(__dirname, "../../web/dist");
// Fingerprint the built shell so long-lived PWA tabs can notice a new deploy.
const BUILD_ID = existsSync(join(webDist, "index.html"))
  ? createHash("sha256").update(readFileSync(join(webDist, "index.html"))).digest("hex").slice(0, 12)
  : "dev";

const HOST = process.env.LOUNGE_HOST ?? "127.0.0.1";
const PORT = Number(process.env.LOUNGE_PORT ?? 3000);
const PI_BIN = process.env.PI_BIN ?? "pi";

async function main() {
  const app = Fastify({ logger: true, bodyLimit: 64 * 1024 * 1024 });
  const scanner = new SessionScanner();
  const settings = await loadSettings();
  const manager = new ChatManager(PI_BIN, settings.defaultWorkspace ?? defaultWorkspace());

  await app.register(fastifyWebsocket);
  registerWs(app, manager, scanner);
  registerRoutes(app, scanner, manager);

  // Serve the built frontend if present (dev mode uses Vite's own server).
  if (existsSync(webDist)) {
    await app.register(fastifyStatic, { root: webDist, prefix: "/" });
    // SPA fallback: unknown non-API GETs get index.html.
    app.setNotFoundHandler((req, reply) => {
      if (req.method === "GET" && !req.url.startsWith("/api") && !req.url.startsWith("/ws")) {
        return reply.sendFile("index.html");
      }
      return reply.code(404).send({ error: "not found" });
    });
  } else {
    app.get("/", async () => ({
      app: "Pi Lounge",
      hint: "web/dist not built — run `npm run build` (or use the Vite dev server)",
    }));
  }

  app.get("/api/health", async () => ({
    ok: true,
    pi: PI_BIN,
    workspace: manager.workspace,
    home: homedir(),
    build: BUILD_ID,
  }));

  await app.listen({ host: HOST, port: PORT });
  app.log.info(`Pi Lounge listening on http://${HOST}:${PORT}`);

  const shutdown = async (signal: string) => {
    app.log.info(`${signal} — shutting down live chats…`);
    await manager.shutdownAll().catch(() => {});
    await app.close().catch(() => {});
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
