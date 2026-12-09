import assert from "node:assert/strict";
import { test } from "node:test";
import guide, { GUIDE, isLounge, loungeUrl } from "./extensions/lounge-guide.ts";

function fakePi() {
  const handlers: Record<string, (event: any, ctx: any) => any> = {};
  const commands: Record<string, { description?: string; handler: (args: string, ctx: any) => any }> = {};
  return {
    handlers,
    commands,
    api: {
      on(event: string, handler: (event: any, ctx: any) => any) {
        handlers[event] = handler;
      },
      registerCommand(name: string, options: any) {
        commands[name] = options;
      },
    } as any,
  };
}

test("guide is a concise menu of Lounge rendering features", () => {
  assert.match(GUIDE, /mermaid/);
  assert.match(GUIDE, /openui/);
  assert.match(GUIDE, /sources/);
  assert.match(GUIDE, /\[\[1\]\]/);
  assert.match(GUIDE, /sandboxed/);
  assert.match(GUIDE, /syntax-highlighted/);
  // A menu, not a cookbook.
  assert.ok(GUIDE.length < 2600, `guide grew too long: ${GUIDE.length}`);
});

test("isLounge only accepts the explicit Lounge signal", () => {
  assert.equal(isLounge({ PI_LOUNGE: "1" } as any), true);
  assert.equal(isLounge({ PI_LOUNGE: "0" } as any), false);
  assert.equal(isLounge({} as any), false);
});

test("loungeUrl prefers the public URL and falls back to the bind address", () => {
  assert.equal(
    loungeUrl({ LOUNGE_PUBLIC_URL: "https://lounge.example.com/" } as any),
    "https://lounge.example.com",
  );
  assert.equal(
    loungeUrl({ LOUNGE_HOST: "100.1.2.3", LOUNGE_PORT: "30303" } as any),
    "http://100.1.2.3:30303",
  );
  assert.equal(loungeUrl({} as any), "http://127.0.0.1:3000");
});

test("inside Lounge the extension injects the guide and /lounge reports the URL", async () => {
  const previous = process.env.PI_LOUNGE;
  process.env.PI_LOUNGE = "1";
  try {
    const { api, handlers, commands } = fakePi();
    guide(api);
    assert.ok(handlers.before_agent_start, "before_agent_start registered");
    const event = { systemPromptOptions: { sections: {} as Record<string, string> } };
    handlers.before_agent_start(event, {});
    assert.equal(event.systemPromptOptions.sections.lounge_rendering, GUIDE);

    assert.ok(commands.lounge, "/lounge registered");
    const notices: string[] = [];
    await commands.lounge.handler("", { ui: { notify: (text: string) => notices.push(text) } });
    assert.match(notices[0], /Pi Lounge · http/);
  } finally {
    if (previous === undefined) delete process.env.PI_LOUNGE;
    else process.env.PI_LOUNGE = previous;
  }
});

test("outside Lounge the extension stays out of the system prompt", () => {
  const previous = process.env.PI_LOUNGE;
  delete process.env.PI_LOUNGE;
  try {
    const { api, handlers, commands } = fakePi();
    guide(api);
    assert.equal(handlers.before_agent_start, undefined);
    assert.ok(commands.lounge, "/lounge still available to boot a checkout");
  } finally {
    if (previous !== undefined) process.env.PI_LOUNGE = previous;
  }
});