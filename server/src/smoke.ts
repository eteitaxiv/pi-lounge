// Smoke test: spawn a real pi RPC child, prompt it, print the assembled view.
// Run: node server/src/smoke.ts
import { PiChild } from "./rpc/child.ts";
import { ChatViewAssembler } from "./chats/view.ts";

const child = new PiChild("pi", [], "/tmp", {
  onStderr: (l) => console.error("[stderr]", l),
});

const asm = new ChatViewAssembler();
let settled = false;

child.handlers.onRecord = (r) => {
  if (r.type === "agent_settled") settled = true;
  const u = asm.handleRecord(r);
  if (u?.append) console.log("[append]", JSON.stringify(u.append).slice(0, 140));
  if (u?.streaming) process.stdout.write((u.streaming.blocks.map((b: any) => b.text ?? "").join("") ?? "").slice(0, 400) + "\r");
};

const state = await child.send({ type: "get_state" });
console.log("state ok:", state.model?.id, "| streaming:", state.isStreaming);

const res = await child.send({ type: "prompt", message: "Reply with exactly: Lounge smoke test OK" });
console.log("prompt disposition:", res.disposition);

const deadline = Date.now() + 120_000;
while (!settled && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));

console.log("\n--- messages ---");
for (const m of asm.messages) console.log(m.kind, JSON.stringify(m).slice(0, 200));
console.log("settled:", settled, "| running:", asm.meta.running);

await child.shutdown();
console.log("child exited cleanly");
process.exit(settled ? 0 : 1);
