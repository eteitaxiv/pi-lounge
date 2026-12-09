import { useMemo } from "react";

/**
 * ```sources fenced block — numbered source cards for [[n]] citations.
 *
 * Accepts a JSON array of { title, url, snippet } or { sources: [...] }.
 * Invalid JSON renders a quiet error with the raw text, never a crash.
 */
interface Source {
  title: string;
  url: string;
  snippet: string;
}

function parseSources(raw: string): { ok: true; sources: Source[] } | { ok: false; error: string } {
  let data: any;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, error: "invalid JSON" };
  }
  const list = Array.isArray(data) ? data : Array.isArray(data?.sources) ? data.sources : null;
  if (!list) return { ok: false, error: "expected an array of sources" };
  const sources = list.map((item: any) => {
    if (typeof item === "string") return { title: item, url: "", snippet: "" };
    if (!item || typeof item !== "object") return { title: "", url: "", snippet: "" };
    return {
      title: String(item.title ?? item.name ?? item.url ?? "").trim(),
      url: String(item.url ?? item.href ?? "").trim(),
      snippet: String(item.snippet ?? item.description ?? item.text ?? "").trim(),
    };
  });
  return { ok: true, sources: sources.filter((s: Source) => s.title || s.url) };
}

function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function Sources({ raw }: { raw: string }) {
  const parsed = useMemo(() => parseSources(raw), [raw]);
  if (!parsed.ok) {
    return (
      <div className="sources-error">
        <span>sources: {parsed.error}</span>
        <pre>{raw.slice(0, 2000)}</pre>
      </div>
    );
  }
  if (parsed.sources.length === 0) return null;
  return (
    <div className="sources">
      <div className="sources-title">Sources</div>
      <ol className="sources-list">
        {parsed.sources.map((source, i) => {
          const n = i + 1;
          const domain = domainOf(source.url);
          const safeUrl = /^https?:\/\//i.test(source.url) ? source.url : null;
          return (
            <li key={i} data-source={n} className="source-card">
              <span className="source-num">{n}</span>
              <div className="min-w-0">
                <div className="source-head">
                  {safeUrl ? (
                    <a href={safeUrl} target="_blank" rel="noreferrer noopener" className="source-link">
                      {source.title || domain || safeUrl}
                    </a>
                  ) : (
                    <span className="source-link">{source.title}</span>
                  )}
                  {domain && <span className="source-domain">{domain}</span>}
                </div>
                {source.snippet && <p className="source-snippet">{source.snippet}</p>}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}