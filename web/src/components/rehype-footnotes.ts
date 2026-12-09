/**
 * Repair GFM footnote targets after rehype-sanitize.
 *
 * remark-gfm prefixes generated IDs with `user-content-`. Sanitizing that
 * tree applies the clobber prefix a second time, while hrefs stay unchanged:
 * #user-content-fn-1 then points at user-content-user-content-fn-1.
 * Normalize only GFM's known footnote IDs; unrelated HTML IDs are untouched.
 */
import { visit } from "unist-util-visit";

const DOUBLE_FOOTNOTE_ID = /^user-content-(user-content-(?:fnref|fn|footnote-label)(?:-.*)?)$/;

export function rehypeFootnoteTargets() {
  return (tree: any) => {
    visit(tree, "element", (node: any) => {
      const id = node?.properties?.id;
      if (typeof id !== "string") return;
      const match = DOUBLE_FOOTNOTE_ID.exec(id);
      if (match) node.properties.id = match[1];
    });
  };
}
