import assert from "node:assert/strict";
import { test } from "node:test";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { looksLikeMath, remarkMathCurrency } from "../../web/src/components/remark-math-currency.ts";
import { remarkMathDisplay } from "../../web/src/components/remark-math-display.ts";

function parse(value: string) {
  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkMath)
    .use(remarkMathDisplay)
    .use(remarkMathCurrency);
  return processor.runSync(processor.parse(value));
}

function kinds(tree: any): string[] {
  return (tree.children[0]?.children ?? []).map((node: any) =>
    node.type === "inlineMath" ? `math:${node.value}` : node.type === "text" ? `text:${node.value}` : node.type,
  );
}

test("currency prose with emphasis is not swallowed by inline math", () => {
  const tree = parse(
    "$60–73. And the only real lever on the **rate** is cadence: quarterly is $7.33/kWh, annual $6.67—at 9 kWh that's $72 vs $66 vs $60 a month.",
  );
  const paragraph = tree.children[0];
  assert.equal(paragraph.children.some((n: any) => n.type === "inlineMath"), false);
  assert.equal(paragraph.children.some((n: any) => n.type === "strong"), true);
  const text = paragraph.children.map((n: any) => n.value ?? n.children?.[0]?.value ?? "").join("");
  assert.match(text, /\$60–73/);
  assert.match(text, /\$7\.33\/kWh/);
  assert.match(text, /\$72 vs \$66 vs \$60/);
});

test("real inline and display math still parse", () => {
  const inline = parse("$x^2$ and $y_1$ and $\\alpha$ and $1+1=2$");
  const maths = inline.children[0].children.filter((n: any) => n.type === "inlineMath");
  assert.deepEqual(maths.map((n: any) => n.value), ["x^2", "y_1", "\\alpha", "1+1=2"]);

  const display = parse("$$\nx^2\n$$");
  assert.equal(display.children[0].type, "math");
});

test("standalone same-line display math survives with every delimiter and TeX command", () => {
  const tree = parse("$$\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}$$");
  assert.equal(tree.children[0].type, "math");
  assert.equal(tree.children[0].value, "\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}");
  assert.equal(tree.children[0].data.hName, "pre");
  assert.deepEqual(tree.children[0].data.hChildren[0].children[0], {
    type: "text",
    value: "\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}",
  });
});

test("complex inline TeX is not mistaken for prose between currency amounts", () => {
  const tree = parse("$\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}$");
  assert.equal(tree.children[0].children[0].type, "inlineMath");
  assert.equal(tree.children[0].children[0].value, "\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}");
});

test("double dollars inside a sentence stay inline and are never currency-rescued", () => {
  const tree = parse("before $$x^2$$ after");
  const math = tree.children[0].children.find((n: any) => n.type === "inlineMath");
  assert.equal(math.value, "x^2");
});

test("bare amounts and ranges are not math", () => {
  for (const value of ["$60$", "$7.33$", "$60–73$", "$1,200$", "$18 looks like a third of $50"]) {
    const tree = parse(value);
    assert.equal(tree.children[0].children.some((n: any) => n.type === "inlineMath"), false, value);
  }
});

test("short TeX expressions remain math", () => {
  for (const value of ["$a$", "$x$", "$\\frac{1}{2}$", "$60 + 73$", "$60\\pm73$", "$60{,}73$"]) {
    const tree = parse(value);
    assert.equal(tree.children[0].children.some((n: any) => n.type === "inlineMath"), true, value);
  }
});

test("looksLikeMath rejects prose and accepts TeX", () => {
  assert.equal(looksLikeMath("60–73. And the only real lever on the **rate** is cadence"), false);
  assert.equal(looksLikeMath("x^2"), true);
  assert.equal(looksLikeMath("\\alpha"), true);
  assert.equal(looksLikeMath("60"), false);
  assert.equal(looksLikeMath("60–73"), false);
  assert.equal(looksLikeMath("\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}"), true);
});