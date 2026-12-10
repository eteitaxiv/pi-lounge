import { Fragment, isValidElement, memo, useEffect, useMemo, useState, type ComponentPropsWithoutRef, type ReactNode } from "react";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkBreaks from "remark-breaks";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import DOMPurify from "dompurify";
import { useLounge } from "../store.ts";
import { imageSrc } from "../paths.ts";
import { IconCheck, IconCopy } from "./icons.tsx";
import { remarkCitations } from "./remark-citations.ts";
import { remarkMathCurrency } from "./remark-math-currency.ts";
import { remarkMathDisplay } from "./remark-math-display.ts";
import { rehypeFootnoteTargets } from "./rehype-footnotes.ts";
import { splitSessionReferences, type RenderedReference } from "../../../server/src/shared/reference.ts";
import { fetchSession } from "../api.ts";
import { IconChevronRight, IconLink } from "./icons.tsx";
import { OpenUI } from "./OpenUI.tsx";
import { Sources } from "./Sources.tsx";

/**
 * Raw HTML in markdown is parsed, then sanitized with GitHub's allow-list
 * (no scripts, event handlers, iframes, or javascript: URLs). Fenced ```html
 * blocks get a second, stronger treatment: a sandboxed iframe with its own
 * CSP, so model-written pages can be previewed without touching the app.
 */
const sanitizeSchema = {
  ...defaultSchema,
  // `file:` is allowed through so the img/a components can route a local file
  // link to the file API; every other non-web protocol is still dropped.
  protocols: {
    ...defaultSchema.protocols,
    href: [...(defaultSchema.protocols?.href ?? []), "file"],
    src: [...(defaultSchema.protocols?.src ?? []), "file"],
  },
  attributes: {
    ...defaultSchema.attributes,
    "*": [...(defaultSchema.attributes?.["*"] ?? []), "className"],
    code: [...(defaultSchema.attributes?.code ?? []), "className"],
    span: [...(defaultSchema.attributes?.span ?? []), "className"],
  },
};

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
              securityLevel: "strict",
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
        if (!cancelled) {
          setSvg(svg);
          setError(null);
        }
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
    <div className="mermaid-svg" dangerouslySetInnerHTML={{ __html: svg }} />
  ) : (
    <div className="mermaid-loading">rendering diagram…</div>
  );
}

function MermaidBlock({ chart, streaming }: { chart: string; streaming: boolean }) {
  return (
    <div className="codeblock">
      <div className="codeblock-bar">
        <span>mermaid</span>
        <CopyButton text={chart} />
      </div>
      <div className="mermaid-body">
        {streaming ? <div className="mermaid-loading">drawing diagram…</div> : <Mermaid chart={chart} />}
      </div>
    </div>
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

/**
 * A chat the user attached to this message. The quoted text is already in the
 * message; the card keeps it collapsed and links to the whole session.
 */
function SessionReferenceCard({ ref }: { ref: RenderedReference }) {
  const activeFile = useLounge((s) => (s.activeChatId ? s.views[s.activeChatId]?.sessionFile : null));
  const toast = useLounge((s) => s.toast);
  const open = async () => {
    if (!ref.path || ref.path === activeFile) return;
    try {
      useLounge.getState().openHistory(await fetchSession(ref.path));
    } catch {
      toast("Could not open that chat");
    }
  };
  const meta = [ref.messages === null ? null : `${ref.messages} message${ref.messages === 1 ? "" : "s"}`, ref.omitted > 0 ? `${ref.omitted} omitted` : null]
    .filter(Boolean)
    .join(" · ");
  return (
    <details className="session-ref">
      <summary className="session-ref-head">
        <span className="session-ref-icon">
          <IconLink size={13} />
        </span>
        <span className="session-ref-label">Referenced chat</span>
        <button
          className="session-ref-title"
          onClick={(e) => {
            e.preventDefault();
            void open();
          }}
          title={ref.path}
        >
          {ref.title}
        </button>
        {meta && <span className="session-ref-meta">{meta}</span>}
        <IconChevronRight size={14} className="session-ref-chevron" />
      </summary>
      {ref.body && <div className="session-ref-body">{ref.body}</div>}
    </details>
  );
}

/** The workspace of whatever is on screen: the open chat, or the history being read. */
const selectBase = (s: { activeChatId: string | null; views: Record<string, { cwd?: string }>; history: { summary: { cwd?: string } } | null }) =>
  s.activeChatId ? s.views[s.activeChatId]?.cwd : s.history?.summary.cwd;

function MarkdownImage({ src, alt, base, ...rest }: any) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  const resolved = imageSrc(String(src), base);
  const label = String(alt ?? "");
  if (failed) {
    return (
      <span className="markdown-image-error">
        Image unavailable{label ? ` — ${label}` : ""}.{" "}
        <a href={resolved} target="_blank" rel="noreferrer noopener">
          Open source
        </a>
      </span>
    );
  }
  return (
    <img
      src={resolved}
      alt={label}
      loading="lazy"
      {...rest}
      onError={() => setFailed(true)}
    />
  );
}

const HTML_CSP =
  "default-src 'none'; img-src data: https: http:; style-src 'unsafe-inline'; font-src data:;";

/**
 * Sanitize a model-written HTML document for the preview iframe. The iframe
 * itself is sandboxed without allow-scripts/allow-same-origin/allow-forms,
 * so this is defense in depth: DOMPurify removes active content, the CSP
 * blocks any network except images, and the sandbox blocks the rest.
 */
function sandboxedDocument(raw: string): string {
  const clean = DOMPurify.sanitize(raw, {
    WHOLE_DOCUMENT: true,
    ADD_TAGS: ["style"],
    FORBID_TAGS: ["script", "iframe", "object", "embed", "base", "link", "meta"],
  });
  const head = `<meta http-equiv="Content-Security-Policy" content="${HTML_CSP}"><style>html{color-scheme:dark light}body{font:14px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;padding:16px;margin:0}img{max-width:100%;height:auto}table{border-collapse:collapse}td,th{border:1px solid #8884;padding:4px 8px}pre{white-space:pre-wrap}</style>`;
  if (/<head[\s>]/i.test(clean)) return clean.replace(/<head([^>]*)>/i, `<head$1>${head}`);
  if (/<html[\s>]/i.test(clean)) return clean.replace(/<html([^>]*)>/i, `<html$1><head>${head}</head>`);
  return `<!doctype html><html><head><meta charset="utf-8">${head}</head><body>${clean}</body></html>`;
}

function HtmlBlock({
  code,
  codeChild,
  streaming,
}: {
  code: string;
  codeChild: ReactNode;
  streaming: boolean;
}) {
  const [view, setView] = useState<"preview" | "code">("preview");
  const srcDoc = useMemo(() => sandboxedDocument(code), [code]);
  return (
    <div className="codeblock htmlblock">
      <div className="codeblock-bar">
        <span>html</span>
        <span className="htmlblock-controls">
          {!streaming && (
            <>
              <button
                className={`htmlblock-tab ${view === "preview" ? "htmlblock-tab-active" : ""}`}
                onClick={() => setView("preview")}
              >
                preview
              </button>
              <button
                className={`htmlblock-tab ${view === "code" ? "htmlblock-tab-active" : ""}`}
                onClick={() => setView("code")}
              >
                code
              </button>
            </>
          )}
          <CopyButton text={code} />
        </span>
      </div>
      {!streaming && view === "preview" ? (
        <iframe
          className="htmlblock-frame"
          sandbox=""
          srcDoc={srcDoc}
          title="Sandboxed HTML preview"
          loading="lazy"
          referrerPolicy="no-referrer"
        />
      ) : (
        <pre>{codeChild}</pre>
      )}
    </div>
  );
}

type CodeProps = ComponentPropsWithoutRef<"code"> & { node?: any };

/** Same filter as react-markdown's default, minus its blanket drop of `file:`. */
function loungeUrlTransform(url: string): string {
  return /^file:\/\//i.test(url) ? url : defaultUrlTransform(url);
}

interface MarkdownOptions {
  streaming: boolean;
  onPrompt?: (text: string) => void;
  base?: string | null;
}

function buildComponents({ streaming, onPrompt, base }: MarkdownOptions) {
  return {
    pre({ children, node: _node, ...rest }: any) {
      const child = Array.isArray(children) ? children[0] : children;
      const className: string = child?.props?.className ?? "";
      const lang = /language-(\w+)/.exec(className)?.[1];
      // rehype-highlight turns the code into nested <span> elements;
      // String() on that tree is where the old "[object Object]" copies came from.
      const text = nodeText(child?.props?.children).replace(/\n$/, "");
      if (lang === "mermaid") return <MermaidBlock chart={text} streaming={streaming} />;
      if (lang === "html") return <HtmlBlock code={text} codeChild={children} streaming={streaming} />;
      if (lang === "openui" || lang === "widget" || lang === "card") {
        return (
          <OpenUI
            raw={text}
            streaming={streaming}
            onPrompt={onPrompt}
            base={base}
            renderText={(value) => <Markdown text={value} base={base} />}
          />
        );
      }
      if (lang === "sources") return <Sources raw={text} />;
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
    code({ className, children, node: _node, ...rest }: CodeProps) {
      return (
        <code className={className} {...rest}>
          {children}
        </code>
      );
    },
    img({ src, node: _node, ...rest }: any) {
      if (!src) return null;
      return <MarkdownImage src={src} base={base} {...rest} />;
    },
    a({ href, children, node: _node, ...rest }: any) {
      const h = String(href ?? "");
      const cite = /^#cite-(\d+)$/.exec(h);
      if (cite) {
        return (
          <a
            href={h}
            className="cite-chip"
            title={`Jump to source ${cite[1]}`}
            onClick={(e) => {
              e.preventDefault();
              const root = (e.currentTarget as HTMLElement).closest(".prose-lounge") ?? document;
              const target = root.querySelector(`[data-source="${cite[1]}"]`);
              target?.scrollIntoView({ behavior: "smooth", block: "center" });
            }}
            {...rest}
          >
            {children}
          </a>
        );
      }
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
      // A file:// link is a local file: the browser would refuse to open it
      // from this origin, so route it through the file API like images.
      if (/^file:\/\//i.test(h)) {
        return (
          <a href={imageSrc(h, base)} target="_blank" rel="noreferrer noopener" {...rest}>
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
}

export interface MarkdownProps {
  text: string;
  breaks?: boolean;
  /** True while the model is still writing this text (cards/diagrams wait). */
  streaming?: boolean;
  /** Live-chat hook for OpenUI prompt actions; absent = read-only cards. */
  onPrompt?: (text: string) => void;
  /** Folder that relative image paths resolve against. Defaults to the open chat's workspace. */
  base?: string | null;
}

export const Markdown = memo(function Markdown({
  text,
  breaks = false,
  streaming = false,
  onPrompt,
  base: baseProp,
}: MarkdownProps) {
  const chatBase = useLounge(selectBase);
  const base = baseProp === undefined ? chatBase : baseProp;
  const components = useMemo(() => buildComponents({ streaming, onPrompt, base }), [streaming, onPrompt, base]);
  const remarkPlugins = breaks
    ? [remarkGfm, remarkMath, remarkMathDisplay, remarkMathCurrency, remarkBreaks, remarkCitations]
    : [remarkGfm, remarkMath, remarkMathDisplay, remarkMathCurrency, remarkCitations];
  // Attached chats render as cards instead of their raw block.
  const parts = useMemo(() => (streaming ? null : splitSessionReferences(text)), [text, streaming]);
  const md = (t: string) => (
    <ReactMarkdown
      urlTransform={loungeUrlTransform}
      remarkPlugins={remarkPlugins}
      rehypePlugins={[
        rehypeRaw,
        [rehypeSanitize, sanitizeSchema],
        rehypeFootnoteTargets,
        rehypeKatex,
        [rehypeHighlight, { detect: true, ignoreMissing: true }],
      ]}
      components={components as any}
    >
      {t}
    </ReactMarkdown>
  );
  return (
    <div className="prose-lounge">
      {parts && parts.length > 1
        ? parts.map((p, i) => (p.type === "reference" ? <SessionReferenceCard key={i} ref={p.ref} /> : <Fragment key={i}>{md(p.text)}</Fragment>))
        : md(text)}
    </div>
  );
});