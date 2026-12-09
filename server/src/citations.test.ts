import assert from "node:assert/strict";
import { test } from "node:test";
import { remarkCitations } from "../../web/src/components/remark-citations.ts";

function run(tree: any) {
  remarkCitations()(tree);
  return tree;
}

test("[[n]] markers become in-document citation links", () => {
  const tree = run({
    type: "root",
    children: [
      {
        type: "paragraph",
        children: [{ type: "text", value: "See [[1]] and [[2]]." }],
      },
    ],
  });
  const children = tree.children[0].children;
  assert.deepEqual(
    children.map((n: any) => (n.type === "link" ? `link:${n.url}:${n.children[0].value}` : `text:${n.value}`)),
    ["text:See ", "link:#cite-1:1", "text: and ", "link:#cite-2:2", "text:."]);
});

test("code and existing links are left alone", () => {
  const tree = run({
    type: "root",
    children: [
      { type: "paragraph", children: [{ type: "inlineCode", value: "[[3]]" }] },
      {
        type: "paragraph",
        children: [
          {
            type: "link",
            url: "https://example.com",
            children: [{ type: "text", value: "[[4]]" }],
          },
        ],
      },
    ],
  });
  assert.equal(tree.children[0].children[0].value, "[[3]]");
  assert.equal(tree.children[1].children[0].children[0].value, "[[4]]");
});

test("text without markers is untouched", () => {
  const tree = run({
    type: "root",
    children: [{ type: "paragraph", children: [{ type: "text", value: "plain [1] text" }] }],
  });
  assert.equal(tree.children[0].children.length, 1);
  assert.equal(tree.children[0].children[0].value, "plain [1] text");
});