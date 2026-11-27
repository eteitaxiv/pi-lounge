import type { UiMessage } from "../../server/src/shared/protocol.ts";

/** Export a transcript as readable markdown (client-side, no server round trip). */
export function transcriptToMarkdown(title: string, messages: UiMessage[]): string {
  const lines: string[] = [`# ${title || "Pi Lounge chat"}`, ""];
  for (const m of messages) {
    switch (m.kind) {
      case "user":
        lines.push("## 🧑 You", "", m.text || "", "");
        break;
      case "assistant": {
        const text = m.blocks.filter((b) => b.type === "text").map((b) => (b as any).text).join("\n\n");
        const tools = m.blocks.filter((b) => b.type === "toolCall").map((b) => `- ${b.name}`);
        lines.push("## 🛋️ Pi", "");
        if (tools.length) lines.push(...tools, "");
        if (text) lines.push(text, "");
        break;
      }
      case "toolResult":
        break;
      case "notice":
        lines.push(`> (${m.notice}) ${m.text.slice(0, 200)}`, "");
        break;
    }
  }
  return lines.join("\n");
}

export function downloadText(filename: string, text: string, mime = "text/markdown") {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9çğıöşü\s-]/gi, "")
      .trim()
      .replace(/\s+/g, "-")
      .slice(0, 60) || "chat"
  );
}
