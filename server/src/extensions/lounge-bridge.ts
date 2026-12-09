// @ts-nocheck — loaded by pi's extension loader, not the server tsconfig.
/**
 * Lounge bridge extension — loaded into every `pi --mode rpc` child.
 *
 * RPC's `ctx.ui.custom()` is a no-op, so extensions that draw terminal UIs
 * (pi-token-burden, rpiv-todo, …) silently do nothing in Lounge. This bridge
 * replaces `custom` with a capturing implementation: it calls the extension's
 * component factory with a headless TUI, renders the component to ANSI lines,
 * and writes them to LOUNGE_BRIDGE_DIR. The Lounge server forwards those
 * screens to the browser and writes input files back for key handling.
 *
 * Files in LOUNGE_BRIDGE_DIR:
 *   <id>.screen.json  { id, lines, width, ts } | { id, error, ts }
 *   <id>.closed.json  { id, ts } — component called done()
 *   <id>.input.json   { data } | { close: true } — written by the server
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

interface Captured {
  id: string;
  component: any;
  width: number;
}

export default function (pi: ExtensionAPI) {
  const dir = process.env.LOUNGE_BRIDGE_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });

  const components = new Map<string, Captured>();
  const closed = new Set<string>();
  let timer: NodeJS.Timeout | null = null;

  const writeScreen = (c: Captured) => {
    if (closed.has(c.id)) return;
    try {
      const lines = c.component?.render ? c.component.render(c.width) : [];
      writeFileSync(
        join(dir, `${c.id}.screen.json`),
        JSON.stringify({ id: c.id, lines, width: c.width, ts: Date.now() }),
      );
    } catch (e) {
      writeFileSync(
        join(dir, `${c.id}.screen.json`),
        JSON.stringify({ id: c.id, error: String(e), ts: Date.now() }),
      );
    }
  };

  const writeClosed = (id: string) => {
    try {
      writeFileSync(join(dir, `${id}.closed.json`), JSON.stringify({ id, ts: Date.now() }));
    } catch {
      /* best effort */
    }
  };

  // RPC's get_available_models returns the whole catalogue and get_state does
  // not expose the session's model scope. Persist ctx.scopedModels so the
  // Lounge picker can mirror pi's own scoped/all switch.
  const writeScopedModels = (ctx: any) => {
    try {
      const scoped = Array.isArray(ctx?.scopedModels) ? ctx.scopedModels : [];
      const models = scoped.map((entry: any) => entry?.model).filter(Boolean);
      writeFileSync(join(dir, "scoped-models.json"), JSON.stringify({ models, ts: Date.now() }));
    } catch {
      /* best effort — an empty/missing file means "all models" */
    }
  };

  const ensureTimer = () => {
    if (timer) return;
    timer = setInterval(() => {
      // Editor shim: an extension asked to open a file. Turn it into a
      // read-only screen instead of letting it write to RPC stdout.
      for (const f of readdirSync(dir)) {
        if (!f.startsWith("editor-request-") || !f.endsWith(".json")) continue;
        const full = join(dir, f);
        let info: any;
        try {
          info = JSON.parse(readFileSync(full, "utf8"));
        } catch {
          rmSync(full, { force: true });
          continue;
        }
        rmSync(full, { force: true });
        const id = `editor-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        try {
          const content = readFileSync(String(info.path), "utf8");
          writeFileSync(
            join(dir, `${id}.screen.json`),
            JSON.stringify({
              id,
              lines: content.replace(/\r/g, "").split("\n"),
              width: 100,
              title: String(info.path).split("/").pop() ?? "editor",
              readOnly: true,
              ts: Date.now(),
            }),
          );
        } catch (e) {
          writeFileSync(
            join(dir, `${id}.screen.json`),
            JSON.stringify({ id, error: `Could not open ${info?.path}: ${e}`, ts: Date.now() }),
          );
        }
      }

      for (const c of [...components.values()]) {
        const inputPath = join(dir, `${c.id}.input.json`);
        let raw: string;
        try {
          raw = readFileSync(inputPath, "utf8");
        } catch {
          continue;
        }
        rmSync(inputPath, { force: true });
        let msg: any;
        try {
          msg = JSON.parse(raw);
        } catch {
          continue;
        }
        if (msg?.close) {
          try {
            c.component?.dispose?.();
          } catch {
            /* ignore */
          }
          components.delete(c.id);
          closed.add(c.id);
          writeClosed(c.id);
          continue;
        }
        if (typeof msg?.data === "string") {
          try {
            c.component?.handleInput?.(msg.data);
          } catch {
            /* ignore */
          }
          writeScreen(c);
        }
      }
      if (components.size === 0 && timer) {
        clearInterval(timer);
        timer = null;
      }
    }, 80);
  };

  const patch = (ctx: any) => {
    if (!ctx?.ui || ctx.ui.__loungePatched) return;
    ctx.ui.custom = async (factory: any, options: any) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const width = options?.overlayOptions?.width ?? 100;
      let component: any;
      const fakeTui = {
        requestRender() {
          if (component) writeScreen({ id, component, width });
        },
        stop() {},
        start() {},
        terminal: { columns: width, rows: 40 },
      };
      try {
        component = await factory(fakeTui, {}, {}, () => {
          try {
            component?.dispose?.();
          } catch {
            /* ignore */
          }
          components.delete(id);
          closed.add(id);
          writeClosed(id);
        });
        if (!component || typeof component.render !== "function") return undefined;
        const captured: Captured = { id, component, width };
        components.set(id, captured);
        writeScreen(captured);
        ensureTimer();
      } catch (e) {
        writeFileSync(
          join(dir, `${id}.screen.json`),
          JSON.stringify({ id, error: String(e), ts: Date.now() }),
        );
      }
      return undefined;
    };
    ctx.ui.__loungePatched = true;
  };

  pi.on("session_start", (_event, ctx) => {
    patch(ctx);
    writeScopedModels(ctx);
  });
  pi.on("model_select", (_event, ctx) => writeScopedModels(ctx));
  pi.on("before_agent_start", (_event, ctx) => {
    patch(ctx);
    writeScopedModels(ctx);
  });
  pi.on("session_shutdown", () => {
    if (timer) clearInterval(timer);
    timer = null;
    components.clear();
    closed.clear();
  });
}