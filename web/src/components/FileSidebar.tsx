import { useEffect, useState } from "react";
import type { FsEntry } from "../api.ts";
import { fetchDir, fileUrl } from "../api.ts";
import { Markdown } from "./Markdown.tsx";
import { IconFile, IconFolder, IconHome, IconImage, IconX } from "./icons.tsx";

/**
 * Right sidebar: the workspace as a bookshelf, not a cockpit.
 * Browse, preview, drag paths into the composer — no diffs, no git, ever.
 */
export function FileSidebar({ root, onInsert }: { root: string; onInsert: (path: string) => void }) {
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
    else if (
      ["txt", "json", "csv", "log", "yaml", "yml", "toml", "ts", "tsx", "js", "py", "sh", "html", "css"].includes(ext)
    )
      setPreview({ ...entry, kind: "text" });
    else setPreview(null);
  };

  return (
    <div className="flex h-full flex-col bg-elevated">
      <div className="flex h-14 shrink-0 items-center gap-1.5 border-b border-edge px-3">
        <button onClick={() => setDir(root)} className="icon-btn h-8 w-8" title="workspace root">
          <IconHome size={15} />
        </button>
        <span className="min-w-0 flex-1 truncate text-[12px] text-muted" title={dir ?? ""}>
          {(dir ?? "workspace").replace("/home/gerge", "~")}
        </span>
        {preview && (
          <button onClick={() => setPreview(null)} className="icon-btn h-8 w-8" title="close preview">
            <IconX size={14} />
          </button>
        )}
      </div>

      {preview && (
        <div className="flex h-10 shrink-0 items-center gap-2 border-b border-edge bg-surface px-3">
          <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-accent" title={preview.path}>
            {preview.name}
          </span>
          <button
            onClick={() => {
              onInsert(preview.path);
              setPreview(null);
            }}
            className="chip h-[24px] shrink-0 text-[11px]"
          >
            insert path
          </button>
        </div>
      )}

      {error && <div className="px-3 py-2 text-[12px] text-rose">{error}</div>}
      <div className="min-h-0 flex-1 overflow-y-auto py-1.5">
        {preview?.kind === "image" && (
          <div className="p-3">
            <img src={fileUrl(preview.path)} alt={preview.name} className="w-full rounded-xl border border-edge" />
          </div>
        )}
        {preview?.kind === "md" && <MdPreview path={preview.path} />}
        {preview?.kind === "text" && <TextPreview path={preview.path} />}
        {!preview &&
          items.map((entry) => (
            <button
              key={entry.path}
              draggable={!entry.dir}
              onDragStart={(e) => e.dataTransfer.setData("text/plain", entry.path)}
              onClick={() => (entry.dir ? setDir(entry.path) : openFile(entry))}
              onDoubleClick={() => !entry.dir && onInsert(entry.path)}
              className="flex h-8 w-full items-center gap-2.5 px-3 text-left text-[12.5px] text-muted transition-colors hover:bg-surface2 hover:text-ink"
              title={entry.dir ? entry.path : `${entry.path} — drag to attach`}
            >
              <span className="flex h-4 w-4 shrink-0 items-center justify-center text-faint">
                {entry.dir ? <IconFolder size={14} /> : fileIcon(entry.name)}
              </span>
              <span className="truncate">{entry.name}</span>
            </button>
          ))}
        {!preview && items.length === 0 && !error && (
          <div className="px-3 py-6 text-center text-[12px] text-faint">empty folder</div>
        )}
      </div>
    </div>
  );
}

function fileIcon(name: string) {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp"].includes(ext)) return <IconImage size={14} />;
  return <IconFile size={14} />;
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
  if (text === null) return <div className="px-3 py-3 text-[12px] text-faint">loading…</div>;
  return (
    <div className="px-3 py-2 text-[12.5px] [&_.prose-lounge]:!text-[12.5px]">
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
  if (text === null) return <div className="px-3 py-3 text-[12px] text-faint">loading…</div>;
  return <pre className="px-3 py-2 font-mono text-[11px] leading-relaxed text-muted">{text}</pre>;
}