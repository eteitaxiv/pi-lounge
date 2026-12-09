/**
 * Normalize a standalone, same-line $$…$$ span to display math.
 *
 * remark-math treats `$$x$$` as inlineMath unless the delimiters are on
 * separate lines. Lounge's guide explicitly promises display math for the
 * former too, so turn a paragraph containing only that span into the same
 * mdast shape remark-math produces for a fenced math block.
 */
import { visit } from "unist-util-visit";

/** Tell a double-dollar inlineMath node apart from ordinary $…$ inline math. */
export function hasDoubleDollarDelimiter(node: any, source?: string): boolean {
  const start = node?.position?.start?.offset;
  const end = node?.position?.end?.offset;
  if (typeof source === "string" && typeof start === "number") {
    return source.slice(start, start + 2) === "$$";
  }
  // Offsets and mdast values use the same JS string units. A same-line math
  // span contains its value plus either two ($…$) or four ($$…$$) dollars.
  return (
    typeof start === "number" &&
    typeof end === "number" &&
    end - start === String(node?.value ?? "").length + 4
  );
}

export function remarkMathDisplay() {
  return (tree: any, file?: { value?: unknown }) => {
    const source = typeof file?.value === "string" ? file.value : undefined;
    visit(tree, "paragraph", (paragraph: any, index: number | undefined, parent: any) => {
      if (index === undefined || !parent || paragraph.children?.length !== 1) return;
      const math = paragraph.children[0];
      if (math?.type !== "inlineMath" || !hasDoubleDollarDelimiter(math, source)) return;
      const value = String(math.value ?? "");
      parent.children[index] = {
        ...math,
        type: "math",
        meta: null,
        data: {
          hName: "pre",
          hChildren: [
            {
              type: "element",
              tagName: "code",
              properties: { className: ["language-math", "math-display"] },
              children: [{ type: "text", value }],
            },
          ],
        },
      };
    });
  };
}
