/**
 * Tiny remark plugin: turn [[n]] citation markers into in-document links.
 *
 * The matching numbered source list is rendered by a ```sources fenced block
 * (see Sources.tsx). Markers inside existing links or code are left alone.
 */
import { visit } from "unist-util-visit";

const MARKER = /\[\[(\d+)\]\]/g;

export function remarkCitations() {
  return (tree: any) => {
    visit(tree, "text", (node: any, index: number | undefined, parent: any) => {
      if (index === undefined || !parent) return;
      if (parent.type === "link" || parent.type === "linkReference") return;
      const value = String(node.value ?? "");
      if (!value.includes("[[")) return;

      const pieces = value.split(MARKER);
      if (pieces.length === 1) return;

      const replacement: any[] = [];
      pieces.forEach((piece, i) => {
        // split() with one capture group alternates text, number, text, …
        if (i % 2 === 1) {
          replacement.push({
            type: "link",
            url: `#cite-${piece}`,
            children: [{ type: "text", value: piece }],
          });
        } else if (piece) {
          replacement.push({ type: "text", value: piece });
        }
      });
      parent.children.splice(index, 1, ...replacement);
      return index + replacement.length;
    });
  };
}