// @ts-nocheck — loaded by pi's extension loader, not the server tsconfig.
/**
 * Pi Lounge companion extension — loaded into every Lounge child.
 *
 * Two small jobs:
 *
 * 1. Tell the model which rich constructs Lounge renders. This is injected
 *    only when PI_LOUNGE=1 (set by the Lounge server), so installing the
 *    extension globally is harmless in a terminal pi.
 * 2. Register /lounge. Inside Lounge it reports the app URL; outside, it can
 *    boot a local checkout (PI_LOUNGE_HOME) and report the URL once healthy.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** Concise rendering guide — a menu, not a cookbook. */
export const GUIDE = `## Pi Lounge rendering

This chat is running inside Pi Lounge, which renders more than plain Markdown. Use these when they help; ordinary prose is still best most of the time.

- GFM tables, task lists, strikethrough and footnotes; math $…$ and standalone $$…$$ (same-line or on separate lines); images ![alt](path-or-url) — for a file a tool saved, copy the path exactly as reported (relative paths resolve against the workspace).
- Fenced code with a language (\`\`\`ts, \`\`\`python, \`\`\`bash, …) is syntax-highlighted with a copy button.
- \`\`\`mermaid renders a diagram (flowchart, sequenceDiagram, …).
- \`\`\`html renders a sanitized preview in a sandboxed frame (no scripts); raw HTML in Markdown is sanitized too.
- \`\`\`openui renders an interactive card from a JSON node tree. Nodes: card, row, column, text, heading, stat, badge, progress, table, list, divider, image, buttons, form, tabs, accordion. Nested content uses children arrays. Progress uses value/max (max defaults to 100; use value:90 for 90%). Tabs use {"type":"tabs","tabs":[{"label":"A","children":[{"type":"text","text":"…"}]}]}; accordions use {"type":"accordion","sections":[{"title":"…","children":[…]}]}. Forms use {"type":"form","fields":[{"type":"input","name":"note","label":"Note"}],"submitLabel":"Send","action":{"do":"prompt","template":"Note: \${note}"}}. Actions: {"do":"prompt","text":"…"} sends a user message, {"do":"link","url":"https://…"} opens a link, {"do":"copy","text":"…"} copies. Use cards for choices, confirmations, compact summaries and small forms.
- \`\`\`sources renders numbered source cards from [{"title":"…","url":"https://…","snippet":"…"}]; cite them inline as [[1]], [[2]].
- ask_user_question renders as one native questionnaire panel (all questions together, with previews, checkboxes and custom-answer fields). The todo tool shows its open tasks in a live widget above the composer.

Example openui:
{"type":"card","title":"Choose","children":[{"type":"buttons","items":[{"label":"Option A","action":{"do":"prompt","text":"I choose A"}},{"label":"Option B","action":{"do":"prompt","text":"I choose B"}}]}]} `;

export function isLounge(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.PI_LOUNGE === "1";
}

export function loungeUrl(env: NodeJS.ProcessEnv = process.env): string {
  if (env.LOUNGE_PUBLIC_URL) return env.LOUNGE_PUBLIC_URL.replace(/\/$/, "");
  const host = env.LOUNGE_HOST && env.LOUNGE_HOST !== "0.0.0.0" ? env.LOUNGE_HOST : "127.0.0.1";
  return `http://${host}:${env.LOUNGE_PORT ?? 3000}`;
}

async function healthy(url: string): Promise<boolean> {
  try {
    const res = await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(1200) });
    return res.ok;
  } catch {
    return false;
  }
}

export default function (pi: ExtensionAPI) {
  if (isLounge()) {
    pi.on("before_agent_start", (event: any) => {
      // Structured section: pi diffs it against what the model already has,
      // so repeating the same guide costs nothing after the first turn.
      if (event?.systemPromptOptions?.sections) {
        event.systemPromptOptions.sections.lounge_rendering = GUIDE;
      }
    });
  }

  pi.registerCommand("lounge", {
    description: isLounge() ? "Show the Pi Lounge address" : "Start Pi Lounge from a local checkout",
    handler: async (_args: string, ctx: any) => {
      const url = loungeUrl();
      if (isLounge()) {
        ctx.ui.notify(`Pi Lounge · ${url}`, "info");
        return;
      }
      if (await healthy(url)) {
        ctx.ui.notify(`Pi Lounge is already running · ${url}`, "info");
        return;
      }
      const home = process.env.PI_LOUNGE_HOME ?? join(homedir(), "Dev", "pi-chat");
      if (!existsSync(join(home, "package.json"))) {
        ctx.ui.notify(`Pi Lounge checkout not found at ${home} — set PI_LOUNGE_HOME`, "error");
        return;
      }
      try {
        const child = spawn("npm", ["run", "start"], {
          cwd: home,
          detached: true,
          stdio: "ignore",
          env: {
            ...process.env,
            LOUNGE_HOST: "127.0.0.1",
            LOUNGE_PORT: new URL(url).port || "3000",
          },
        });
        child.unref();
      } catch (e) {
        ctx.ui.notify(`Could not start Pi Lounge: ${e}`, "error");
        return;
      }
      for (let i = 0; i < 20; i++) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        if (await healthy(url)) {
          ctx.ui.notify(`Pi Lounge started · ${url}`, "info");
          return;
        }
      }
      ctx.ui.notify(`Pi Lounge is starting · ${url}`, "warning");
    },
  });
}