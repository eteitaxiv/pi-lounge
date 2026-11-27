import { useEffect, useState } from "react";
import type { FsEntry } from "../api.ts";
import { fetchDir, fileUrl } from "../api.ts";
import { Markdown } from "./Markdown.tsx";

/**
 * Right sidebar: the workspace as a bookshelf, not a cockpit.
 * Browse, preview, insert paths — no diffs, no git, ever.
 */
export function FileSidebar({
  root,
  onInsert,
}: {
  root: string;
  onInsert: (path: string) => void;
}) {
  const [dir, setDir] = useState<string | null>(null);
  const [items, setItems] = useState<FsEntry[]>([]);
  const [preview, setPreview] = useState<{ name: string; path: string; kind: "md" | "image" | "text" } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDir(root);
    setPreview(null);
  }, [root]);

  useEffect(() => {
    if (!dir) return;
    let cancelled = false;
    setError(null);
    fetchDir(dir)
      .then((d) => {
        if (!cancelled) setItems(d.items);
      })
      .catch((e) => {
        if (!cancelled) setError(String(e.message ?? e));
      });
    return () => {
      cancelled = true;
    };
  }, [dir]);

  const openFile = (entry: FsEntry) => {
    const ext = entry.name.split(".").pop()?.toLowerCase() ?? "";
    if (["md", "markdown"].includes(ext)) setPreview({ ...entry, kind: "md" });
    else if (["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp"].includes(ext)) setPreview({ ...entry, kind: "image" });
    else if (["txt", "json", "csv", "log", "yaml", "yml", "toml", "ts", "tsx", "js", "py", "sh", "html", "css"].includes(ext))
      setPreview({ ...entry, kind: "text" });
    else setPreview(null);
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-edge px-3 text-xs text-muted">
        <button onClick={() => setDir(null)} className="flex h-6 w-6 shrink-0 items-center justify-center rounded hover:bg-surface2 hover:text-ink" title="home">
          ⌂
        </button>
        <span className="truncate" title={dir ?? ""}>
          {dir ? dir.replace("/home/gerge", "~") : "workspace"}
        </span>
      </div>
      {preview && (
        <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-edge px-3">
          <span className="truncate text-xs text-accent" title={preview.path}>
            {preview.name}
          </span>
          <button
            onClick={() => {
              onInsert(preview.path);
              setPreview(null);
            }}
            className="shrink-0 rounded-full border border-edge px-2 py-0.5 text-[11px] text-muted hover:border-accent/50 hover:text-ink"
          >
            insert path
          </button>
        </div>
      )}
      {error && <div className="px-3 py-2 text-xs text-rose">{error}</div>}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {preview && preview.kind === "image" && (
          <div className="p-2">
            <img src={fileUrl(preview.path)} alt={preview.name} className="w-full rounded-lg border border-edge" />
          </div>
        )}
        {preview && preview.kind === "md" && <MdPreview path={preview.path} />}
        {preview && preview.kind === "text" && <TextPreview path={preview.path} />}
        {!preview &&
          items.map((entry) => (
            <button
              key={entry.path}
              onClick={() => (entry.dir ? setDir(entry.path) : openFile(entry))}
              onDoubleClick={() => !entry.dir && onInsert(entry.path)}
              className="flex h-8 w-full items-center gap-2 px-3 text-left text-[13px] text-muted transition-colors hover:bg-surface2 hover:text-ink"
            >
              <span className="flex h-5 w-5 shrink-0 items-center justify-center text-xs">{entry.dir ? "📁" : fileEmoji(entry.name)}</span>
              <span className="truncate">{entry.name}</span>
            </button>
          ))}
        {!preview && items.length === 0 && !error && <div className="px-3 py-4 text-xs text-faint">empty folder</div>}
      </div>
    </div>
  );
}

function fileEmoji(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp"].includes(ext)) return "🖼️";
  if (ext === "pdf") return "📕";
  if (["md", "markdown", "txt"].includes(ext)) return "📄";
  if (["json", "yaml", "yml", "toml"].includes(ext)) return "⚙️";
  return "📄";
}

function MdPreview({ path }: { path: string }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch(fileUrl(path))
      .then((r) => r.text())
      .then((t) => !cancelled && setText(t))
      .catch(() => !cancelled && setText(null));
    return () => {
      cancelled = true;
    };
  }, [path]);
  if (text === null) return <div className="px-3 py-3 text-xs text-faint">loading…</div>;
  return (
    <div className="px-3 py-2 text-[13px] [&_.prose-lounge]:!text-[13px]">
      <Markdown text={text} />
    </div>
  );
}

function TextPreview({ path }: { path: string }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch(fileUrl(path))
      .then((r) => r.text())
      .then((t) => !cancelled && setText(t.slice(0, 30000)))
      .catch(() => !cancelled && setText(null));
    return () => {
      cancelled = true;
    };
  }, [path]);
  if (text === null) return <div className="px-3 py-3 text-xs text-faint">loading…</div>;
  return <pre className="px-3 py-2 text-[11px] leading-relaxed text-muted">{text}</pre>;
}
