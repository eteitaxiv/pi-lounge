// E2E: connect WS, create a live chat, prompt pi, wait for the answer.
// Run against a running server: node server/src/e2e.ts [port]
import WebSocket from "ws";

const port = process.argv[2] ?? "3456";
const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);

let phase: "create" | "prompt" | "wait" | "reopen" | "verify" = "create";
let chatId: string | null = null;
let answer: string | null = null;
let streamText = "";

ws.on("open", () => ws.send(JSON.stringify({ t: "hello" })));

ws.on("message", (raw: Buffer) => {
  const msg = JSON.parse(raw.toString());
  switch (msg.t) {
    case "snapshot":
      if (phase === "create") {
        console.log("live chats at start:", msg.chats.length);
        phase = "prompt";
        ws.send(JSON.stringify({ t: "new" }));
      }
      break;
    case "chat:state":
      if (phase === "prompt") {
        chatId = msg.view.chatId;
        console.log("chat created:", chatId.slice(0, 8), "| model:", msg.view.model?.id);
        phase = "wait";
        ws.send(JSON.stringify({ t: "prompt", chatId, message: "Reply with exactly: e2e pipeline green" }));
      } else if (phase === "verify") {
        const last = msg.view.messages.filter((m: any) => m.kind === "assistant").at(-1);
        answer = last?.blocks?.map((b: any) => b.text ?? "").join("") ?? null;
        console.log("final answer:", JSON.stringify(answer));
        ws.send(JSON.stringify({ t: "close", chatId }));
        setTimeout(() => {
          console.log("done ✔");
          process.exit(answer === "e2e pipeline green" ? 0 : 1);
        }, 1500);
      }
      break;
    case "chat:update":
      if (msg.append) console.log("  append:", msg.append.kind);
      if (msg.streaming) {
        const t = msg.streaming.blocks.map((b: any) => b.text ?? "").join("");
        if (t.length > streamText.length) {
          streamText = t;
          process.stdout.write(`\r  stream: ${t.slice(-30)}`);
        }
      }
      if (msg.patch?.running === false && phase === "wait") {
        phase = "reopen";
        ws.send(JSON.stringify({ t: "open", chatId })); // state replay, like a reconnect
        setTimeout(() => {
          phase = "verify";
          ws.send(JSON.stringify({ t: "open", chatId }));
        }, 300);
      }
      break;
    case "error":
      console.error("server error:", msg.message);
      process.exit(1);
  }
});

setTimeout(() => {
  console.error("timeout");
  process.exit(1);
}, 120_000);
