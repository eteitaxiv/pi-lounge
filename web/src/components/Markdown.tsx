import { memo, useEffect, useState, type ComponentPropsWithoutRef } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";

/** Rewrite local filesystem paths in markdown images to our raw file API. */
function imgSrc(src: string): string {
  if (/^(https?:|data:|blob:)/.test(src)) return src;
  if (src.startsWith("~/")) src = src.slice(2);
  return `/api/fs?path=${encodeURIComponent(src)}`;
}

let mermaidPromise: Promise<any> | null = null;
let mermaidCounter = 0;

function Mermaid({ chart }: { chart: string }) {
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (!mermaidPromise) {
          mermaidPromise = import("mermaid").then((m) => {
            m.default.initialize({
              startOnLoad: false,
              theme: "dark",
              themeVariables: {
                background: "#131110",
                primaryColor: "#242019",
                primaryTextColor: "#e9e3d8",
                primaryBorderColor: "#332d23",
                lineColor: "#a2967f",
                textColor: "#e9e3d8",
              },
            });
            return m.default;
          });
        }
        const mermaid = await mermaidPromise;
        const { svg } = await mermaid.render(`lounge-mmd-${++mermaidCounter}`, chart);
        if (!cancelled) setSvg(svg);
      } catch (e: any) {
        if (!cancelled) setError(String(e?.message ?? e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [chart]);
  if (error) {
    return (
      <pre className="text-xs text-rose" style={{ whiteSpace: "pre-wrap" }}>
        mermaid: {error}
      </pre>
    );
  }
  return svg ? (
    <div className="my-3 overflow-x-auto" dangerouslySetInnerHTML={{ __html: svg }} />
  ) : (
    <div className="my-3 rounded-lg border border-edge bg-surface px-4 py-3 text-sm text-muted">rendering diagram…</div>
  );
}

type CodeProps = ComponentPropsWithoutRef<"code"> & { node?: any };

const components = {
  code({ className, children, ...rest }: CodeProps) {
    const lang = /language-(\w+)/.exec(className ?? "")?.[1];
    const text = String(children ?? "");
    if (lang === "mermaid") return <Mermaid chart={text} />;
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
    return (
      <a href={href} target="_blank" rel="noreferrer noopener" {...rest}>
        {children}
      </a>
    );
  },
};

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="prose-lounge">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex, [rehypeHighlight, { detect: true, ignoreMissing: true }]]}
        components={components as any}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
});
