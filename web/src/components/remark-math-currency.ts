/**
 * Currency-safe inline math for remark-math.
 *
 * remark-math's default single-dollar tokenizer accepts `$60–73. And the
 * only real lever on the **rate** is cadence: quarterly is $7.33/kWh` as one
 * math span. That is technically valid TeX delimiting, but disastrous for an
 * assistant that writes dollar amounts in prose.
 *
 * This plugin runs after remark-math and rescues prose-like inlineMath nodes:
 * they become literal `$…$` text and are re-parsed by the active Markdown
 * grammar, so bold/italic/links inside the rejected span still render. Real
 * TeX (`$x^2$`, `$\\alpha$`, `$1+1=2$`, `$$…$$`) is left untouched.
 */
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfm } from "micromark-extension-gfm";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { visit } from "unist-util-visit";
import { hasDoubleDollarDelimiter } from "./remark-math-display.ts";

/** Does this look like a TeX expression rather than a currency amount? */
export function looksLikeMath(value: string): boolean {
  const text = value.trim();
  if (!text) return false;

  // Prose is decisive: a math span that contains Markdown emphasis, a
  // sentence, or several words is almost always two currency amounts with
  // ordinary writing between them. Real TeX does not contain `**bold**`.
  if (/\*\*|__|~~/.test(text)) return false;
  // An explicit TeX command is stronger evidence than the spaces and command
  // names (\infty, \sqrt, …) that the prose heuristic below would miscount.
  if (/\\[a-zA-Z]+/.test(text)) return true;
  if (/[.!?]\s+[A-Z]/.test(text)) return false;
  if ((text.match(/\s+/g) ?? []).length >= 3 && /[a-z]{3,}/.test(text)) return false;

  // Commands, braces, scripts, operators and relations are TeX signals.
  if (/[\\{}^_=+*/<>|~]/.test(text)) return true;
  if (/-/.test(text) && text.length <= 24) return true;
  if (/[α-ωΑ-Ω∞∑∫√π≠≤≥±×÷]/.test(text)) return true;
  if (/\b(sin|cos|tan|log|ln|exp|lim|min|max)\b/.test(text)) return true;
  // A bare number, decimal, percent or thousands-grouped amount is currency.
  if (/^\d[\d,.]*%?$/.test(text)) return false;
  // Number ranges without an explicit TeX operator are also amounts.
  if (/^\d[\d,.]*\s*[–—]\s*\d[\d,.]*$/.test(text)) return false;
  // Short variable-like expressions are math; anything else is prose.
  return /^[a-zA-Z](?:\s*[a-zA-Z0-9])?$/.test(text);
}

/** Reparse a rescued span with the same extensions Lounge uses. */
function reparseInline(value: string): any[] {
  // Deliberately no math extension: this span was already rejected as prose,
  // so its dollars must stay literal while emphasis/links still parse.
  const tree = fromMarkdown(value, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  });
  return tree.children.flatMap((child: any) => (child.type === "paragraph" ? child.children : [child]));
}

export function remarkMathCurrency() {
  return (tree: any, file?: { value?: unknown }) => {
    const source = typeof file?.value === "string" ? file.value : undefined;
    visit(tree, "inlineMath", (node: any, index: number | undefined, parent: any) => {
      if (index === undefined || !parent) return;
      // Double dollars are an explicit math delimiter, never currency prose.
      // Standalone ones have already become display math; inline ones remain
      // inline, but must not be rescued and lose one of their delimiters.
      if (hasDoubleDollarDelimiter(node, source)) return;
      const value = String(node.value ?? "");
      if (looksLikeMath(value)) return;
      const replacement = reparseInline(`$${value}$`);
      parent.children.splice(index, 1, ...replacement);
      return index + replacement.length;
    });
  };
}