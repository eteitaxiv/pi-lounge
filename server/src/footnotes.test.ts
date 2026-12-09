import assert from "node:assert/strict";
import { test } from "node:test";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkRehype from "remark-rehype";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import { rehypeFootnoteTargets } from "../../web/src/components/rehype-footnotes.ts";

function walk(node: any, fn: (node: any) => void) {
  fn(node);
  for (const child of node.children ?? []) walk(child, fn);
}

test("GFM footnote hrefs resolve after sanitization", async () => {
  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeRaw)
    .use(rehypeSanitize, defaultSchema)
    .use(rehypeFootnoteTargets);
  const tree = await processor.run(
    processor.parse(
      "A footnote[^1].\n\n[^1]: The body with a return link.",
    ),
  );
  const ids = new Set<string>();
  const hrefs: string[] = [];
  walk(tree, (node) => {
    if (typeof node.properties?.id === "string") ids.add(node.properties.id);
    if (typeof node.properties?.href === "string" && node.properties.href.startsWith("#user-content-fn")) {
      hrefs.push(node.properties.href);
    }
  });
  assert.deepEqual(hrefs.sort(), ["#user-content-fn-1", "#user-content-fnref-1"]);
  for (const href of hrefs) assert.ok(ids.has(href.slice(1)), `${href} has no matching element`);
  assert.ok(ids.has("user-content-footnote-label"));
  assert.equal([...ids].some((id) => id.startsWith("user-content-user-content-")), false);
});

test("unrelated raw HTML IDs keep their intentional prefixes", async () => {
  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeRaw)
    .use(rehypeSanitize, defaultSchema)
    .use(rehypeFootnoteTargets);
  const tree = await processor.run(processor.parse('<div id="user-content-user-content-custom">x</div>'));
  let id = "";
  walk(tree, (node) => {
    if (node.tagName === "div") id = node.properties.id;
  });
  // Sanitization adds its normal prefix; the footnote repair must not touch it.
  assert.equal(id, "user-content-user-content-user-content-custom");
});
