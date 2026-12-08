import type { TreeNode } from "../../../server/src/shared/protocol.ts";

export interface SessionTreeRow {
  node: TreeNode;
  depth: number;
}

/**
 * Flatten the session tree for display without indenting ordinary linear
 * message/tool chains. Only children below an actual branch gain a level.
 */
export function flattenSessionTree(nodes: TreeNode[]): SessionTreeRow[] {
  const rows: SessionTreeRow[] = [];
  const visit = (siblings: TreeNode[], depth: number) => {
    for (const node of siblings) {
      rows.push({ node, depth });
      visit(node.children, node.children.length > 1 ? depth + 1 : depth);
    }
  };
  visit(nodes, 0);
  return rows;
}
