import { isValidElement, memo, useEffect, useState, type ComponentPropsWithoutRef, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkBreaks from "remark-breaks";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import { useLounge } from "../store.ts";
import { IconCheck, IconCopy } from "./icons.tsx";

/** Rewrite local filesystem paths in markdown images to our raw file API. */
function imgSrc(src: string): string {
  if (/^(https?:|data:|blob:)/.test(src)) return src;
  if (src.startsWith("~/")) src = src.slice(2);
  return `/api/fs?path=${encodeURIComponent(src)}`;
}

const mermaidPromises: Record<string, Promise<any>> = {};
let mermaidCounter = 0;

function Mermaid({ chart }: { chart: string }) {
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const theme = useLounge((s) => s.theme);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (!mermaidPromises[theme]) {
          mermaidPromises[theme] = import("mermaid").then((m) => {
            m.default.initialize({
              startOnLoad: false,
              theme: theme === "light" ? "neutral" : "dark",
              themeVariables:
                theme === "light"
                  ? {
                      background: "#f6f4ef",
                      primaryColor: "#f0ece3",
                      primaryTextColor: "#221f1a",
                      primaryBorderColor: "#241f1829",
                      lineColor: "#6f685c",
                      textColor: "#221f1a",
                    }
                  : {
                      background: "#0b0c0f",
                      primaryColor: "#1b1f27",
                      primaryTextColor: "#edeef2",
                      primaryBorderColor: "#ffffff26",
                      lineColor: "#9aa1af",
                      textColor: "#edeef2",
                    },
            });
            return m.default;
          });
        }
        const mermaid = await mermaidPromises[theme];
        const { svg } = await mermaid.render(`lounge-mmd-${++mermaidCounter}`, chart);
        if (!cancelled) setSvg(svg);
      } catch (e: any) {
        if (!cancelled) setError(String(e?.message ?? e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [chart, theme]);
  if (error) {
    return (
      <pre className="text-xs text-rose" style={{ whiteSpace: "pre-wrap" }}>
        mermaid: {error}
      </pre>
    );
  }
  return svg ? (
    <div className="my-4 overflow-x-auto" dangerouslySetInnerHTML={{ __html: svg }} />
  ) : (
    <div className="my-4 rounded-xl border border-edge bg-surface px-4 py-3 text-[13px] text-muted">rendering diagram…</div>
  );
}

/** Flatten React children back to the text the user actually sees. */
function nodeText(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string") return node;
  if (typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join("");
  if (isValidElement(node)) return nodeText((node.props as any).children);
  return "";
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="codeblock-copy"
      onClick={() => {
        navigator.clipboard
          .writeText(text)
          .then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1600);
          })
          .catch(() => {});
      }}
    >
      {copied ? <IconCheck size={12} /> : <IconCopy size={12} />}
      {copied ? "copied" : "copy"}
    </button>
  );
}

type CodeProps = ComponentPropsWithoutRef<"code"> & { node?: any };

const components = {
  pre({ children, ...rest }: any) {
    const child = Array.isArray(children) ? children[0] : children;
    const className: string = child?.props?.className ?? "";
    const lang = /language-(\w+)/.exec(className)?.[1];
    // rehype-highlight turns the code into nested <span> elements; String()
    // on that tree is where the old "[object Object]" copies came from.
    const text = nodeText(child?.props?.children).replace(/\n$/, "");
    if (lang === "mermaid") return <Mermaid chart={text} />;
    return (
      <div className="codeblock">
        <div className="codeblock-bar">
          <span>{lang ?? "text"}</span>
          <CopyButton text={text} />
        </div>
        <pre {...rest}>{children}</pre>
      </div>
    );
  },
  code({ className, children, ...rest }: CodeProps) {
    return (
      <code className={className} {...rest}>
        {children}
      </code>
    );
  },
  img({ src, alt, ...rest }: any) {
    if (!src) return null;
    return <img src={imgSrc(String(src))} alt={alt ?? ""} loading="lazy" {...rest} />;
  },
  a({ href, children, ...rest }: any) {
    const h = String(href ?? "");
    // Footnote refs/backrefs are in-document fragments. Opening them in a new
    // tab (the default for real links) lands on a blank page — scroll instead.
    if (h.startsWith("#")) {
      return (
        <a
          href={h}
          onClick={(e) => {
            e.preventDefault();
            const id = decodeURIComponent(h.slice(1));
            const root = (e.currentTarget as HTMLElement).closest(".prose-lounge") ?? document;
            const target = root.querySelector(`[id="${CSS.escape(id)}"]`);
            target?.scrollIntoView({ behavior: "smooth", block: "center" });
          }}
          {...rest}
        >
          {children}
        </a>
      );
    }
    return (
      <a href={href} target="_blank" rel="noreferrer noopener" {...rest}>
        {children}
      </a>
    );
  },
};

export const Markdown = memo(function Markdown({ text, breaks = false }: { text: string; breaks?: boolean }) {
  return (
    <div className="prose-lounge">
      <ReactMarkdown
        remarkPlugins={breaks ? [remarkGfm, remarkMath, remarkBreaks] : [remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex, [rehypeHighlight, { detect: true, ignoreMissing: true }]]}
        components={components as any}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
});