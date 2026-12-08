import assert from "node:assert/strict";
import { test } from "node:test";
import type { TreeNode } from "./shared/protocol.ts";
import { flattenSessionTree } from "../../web/src/components/treeLayout.ts";

function node(id: string, children: TreeNode[] = []): TreeNode {
  return { id, parentId: null, type: "message", role: "assistant", preview: id, timestamp: null, children };
}

test("session tree: linear history stays at one indent level", () => {
  let root = node("0");
  let cursor = root;
  for (let i = 1; i < 60; i++) {
    const child = node(String(i));
    cursor.children = [child];
    cursor = child;
  }

  const rows = flattenSessionTree([root]);
  assert.equal(rows.length, 60);
  assert.deepEqual(rows.map((row) => row.node.id), Array.from({ length: 60 }, (_, i) => String(i)));
  assert.ok(rows.every((row) => row.depth === 0));
});

test("session tree: only real branches increase indentation", () => {
  const tree = node("root", [
    node("question", [
      node("answer-a", [node("tool-a", [node("nested", [node("nested-a"), node("nested-b", [node("nested-b-child")])])])]),
      node("answer-b", [node("tool-b")]),
    ]),
  ]);

  const rows = flattenSessionTree([tree]);
  assert.deepEqual(
    rows.map((row) => [row.node.id, row.depth]),
    [
      ["root", 0],
      ["question", 0],
      ["answer-a", 1],
      ["tool-a", 1],
      ["nested", 1],
      ["nested-a", 2],
      ["nested-b", 2],
      ["nested-b-child", 2],
      ["answer-b", 1],
      ["tool-b", 1],
    ],
  );
});

test("session tree: preserves pre-order across multiple roots and empty input", () => {
  assert.deepEqual(flattenSessionTree([]), []);
  const rows = flattenSessionTree([node("a", [node("a-1")]), node("b", [node("b-1")])]);
  assert.deepEqual(rows.map((row) => [row.node.id, row.depth]), [["a", 0], ["a-1", 0], ["b", 0], ["b-1", 0]]);
});
