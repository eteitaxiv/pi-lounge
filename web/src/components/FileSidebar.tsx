import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { FsEntry } from "../api.ts";
import { fetchDir, fileUrl, fsDelete, fsMkdir, fsMove, fsUpload, fsWriteText } from "../api.ts";
import { useLounge } from "../store.ts";
import { fileMention, tildePath } from "../paths.ts";
import { Markdown } from "./Markdown.tsx";
import { ConfirmDialog, PromptDialog } from "./Dialog.tsx";
import {
  IconChevronLeft,
  IconDownload,
  IconEdit,
  IconFile,
  IconFilePlus,
  IconFolder,
  IconHome,
  IconImage,
  IconMore,
  IconPlus,
  IconRefresh,
  IconSave,
  IconUpload,
  IconX,
} from "./icons.tsx";

const baseName = (p: string) => p.split("/").filter(Boolean).pop() ?? p;
const parentDir = (p: string) => {
  const parts = p.split("/").filter(Boolean);
  return parts.length > 1 ? "/" + parts.slice(0, -1).join("/") : "/";
};

type Preview = { name: string; path: string; kind: "md" | "image" | "text" };
type Editor = { name: string; path: string; kind: "md" | "text"; original: string; draft: string };

type Dialog =
  | { kind: "mkdir" }
  | { kind: "newText" }
  | { kind: "rename"; entry: FsEntry }
  | { kind: "move"; entry: FsEntry }
  | { kind: "delete"; entry: FsEntry };

const TEXT_EXTS = new Set([
  "txt", "md", "markdown", "json", "csv", "log", "yaml", "yml", "toml",
  "ts", "tsx", "js", "jsx", "py", "sh", "html", "css", "ini", "cfg", "conf",
]);
const isMarkdown = (name: string) => ["md", "markdown"].includes(name.split(".").pop()?.toLowerCase() ?? "");
const isTextName = (name: string) => {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return TEXT_EXTS.has(ext) || !name.includes(".");
};

/**
 * Right sidebar: a mini file manager for the workspace. Browse, preview,
 * upload, drag files into folders, rename/move/delete — still a bookshelf,
 * never a cockpit (no diffs, no git, no terminals).
 */
export function FileSidebar({ root, onInsert }: { root: string; onInsert: (path: string) => void }) {
  const [dir, setDir] = useState<string | null>(null);
  const [items, setItems] = useState<FsEntry[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [discardAction, setDiscardAction] = useState<null | (() => void)>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ entry: FsEntry; x: number; y: number } | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const toast = useLounge((s) => s.toast);
  const home = useLounge((s) => s.home);

  useEffect(() => {
    setDir(root);
    setPreview(null);
    setEditor(null);
  }, [root]);

  const editorDirty = !!editor && editor.draft !== editor.original;

  const guardDirty = (action: () => void) => {
    if (editorDirty) setDiscardAction(() => action);
    else action();
  };

  const navigate = (target: string) => {
    guardDirty(() => {
      setPreview(null);
      setEditor(null);
      setDir(target);
    });
  };

  const closePreview = () => {
    guardDirty(() => {
      setPreview(null);
      setEditor(null);
    });
  };

  const load = (target: string) => {
    setError(null);
    fetchDir(target)
      .then((d) => setItems(d.items))
      .catch((e) => setError(String(e.message ?? e)));
  };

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

  const refresh = () => dir && load(dir);

  // The shelf may climb from the workspace to ~, but never above it: / is
  // pi's business, not the UI's.
  const norm = (p: string) => p.replace(/\/+$/, "") || "/";
  const here = dir === "~" ? home : dir;
  const atHome = !!here && !!home && norm(here) === norm(home);
  const canUp = !!here && norm(here) !== "/" && !atHome;

  const openFile = (entry: FsEntry) => {
    const ext = entry.name.split(".").pop()?.toLowerCase() ?? "";
    if (isMarkdown(entry.name)) setPreview({ ...entry, kind: "md" });
    else if (["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp"].includes(ext)) setPreview({ ...entry, kind: "image" });
    else if (isTextName(entry.name)) setPreview({ ...entry, kind: "text" });
    else setPreview(null);
  };

  const openEditor = async (entry: FsEntry) => {
    try {
      const res = await fetch(fileUrl(entry.path));
      if (!res.ok) throw new Error("Could not read this file.");
      const text = await res.text();
      const kind = isMarkdown(entry.name) ? "md" : "text";
      setPreview({ name: entry.name, path: entry.path, kind });
      setEditor({ name: entry.name, path: entry.path, kind, original: text, draft: text });
    } catch (e: any) {
      toast(e.message ?? "could not open file");
    }
  };

  const saveEditor = async () => {
    if (!editor) return;
    setBusy(true);
    try {
      await fsWriteText(editor.path, editor.draft);
      setEditor(null);
      toast(`Saved ${editor.name}`);
      refresh();
    } catch (e: any) {
      toast(e.message ?? "save failed");
    } finally {
      setBusy(false);
    }
  };

  const createTextFile = async (rawName: string) => {
    const name = rawName.trim();
    if (!name || name === "." || name === ".." || /[/\\]/.test(name)) {
      toast("Use a file name without slashes.");
      return;
    }
    if (name.startsWith(".")) {
      toast("Hidden files are not shown in the shelf.");
      return;
    }
    const path = `${(dir ?? root).replace(/\/$/, "")}/${name}`;
    try {
      await fsWriteText(path, "", true);
      const kind = isMarkdown(name) ? "md" : "text";
      setDialog(null);
      setPreview({ name, path, kind });
      setEditor({ name, path, kind, original: "", draft: "" });
      refresh();
    } catch (e: any) {
      toast(e.message ?? "could not create file");
    }
  };

  const uploadFiles = async (files: File[], targetDir: string) => {
    if (!files.length) return;
    setBusy(true);
    try {
      for (const file of files) {
        const data: string = await new Promise((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
          r.onerror = reject;
          r.readAsDataURL(file);
        });
        await fsUpload(targetDir, file.name, data);
      }
      toast(`Uploaded ${files.length} file${files.length > 1 ? "s" : ""}`);
      refresh();
    } catch (e: any) {
      toast(e.message ?? "upload failed");
    } finally {
      setBusy(false);
    }
  };

  const moveInto = async (source: string, targetDir: string) => {
    const dest = `${targetDir.replace(/\/$/, "")}/${baseName(source)}`;
    if (dest === source) return;
    if (dest.startsWith(source + "/")) {
      toast("Cannot move a folder into itself");
      return;
    }
    try {
      await fsMove(source, dest);
      toast(`Moved ${baseName(source)}`);
      refresh();
    } catch (e: any) {
      toast(e.message ?? "move failed");
    }
  };

  const onDrop = async (e: React.DragEvent, targetDir: string) => {
    e.preventDefault();
    setDragOver(null);
    const files = Array.from(e.dataTransfer.files);
    if (files.length) {
      await uploadFiles(files, targetDir);
      return;
    }
    // Internal moves carry a private type; text/plain is the @-mention that
    // the composer (or any text target) receives on drop.
    let path = e.dataTransfer.getData("application/x-lounge-path");
    if (!path) {
      // Fallback for browsers that drop custom types: parse our @-mention.
      const text = e.dataTransfer.getData("text/plain").trim();
      const m = /^@"(.*)"$/.exec(text) ?? /^@(\S+)$/.exec(text);
      if (m) path = m[1].replace(/\/$/, "");
    }
    if (path) await moveInto(path, targetDir);
  };

  const doDelete = async (entry: FsEntry) => {
    try {
      await fsDelete(entry.path, entry.dir);
      toast(`Deleted ${entry.name}`);
      if (preview?.path === entry.path) setPreview(null);
      if (editor?.path === entry.path) setEditor(null);
      refresh();
    } catch (e: any) {
      toast(e.message ?? "delete failed");
    }
  };

  return (
    <div className="flex h-full flex-col bg-elevated">
      {/* toolbar */}
      <div className="flex h-14 shrink-0 items-center gap-1 border-b border-edge px-2">
        <button
          onClick={() => here && canUp && navigate(parentDir(here))}
          disabled={!canUp}
          className="icon-btn h-8 w-8 disabled:opacity-30"
          title={atHome ? "home — top of the shelf" : "up one folder"}
        >
          <IconChevronLeft size={15} />
        </button>
        <button onClick={() => navigate(root)} className="icon-btn h-8 w-8" title="workspace root">
          <IconHome size={15} />
        </button>
        <span className="min-w-0 flex-1 truncate px-1 text-[12px] text-muted" title={dir ?? ""}>
          {dir ? tildePath(dir) : "workspace"}
        </span>
        <button
          onClick={() => guardDirty(() => setDialog({ kind: "newText" }))}
          className="icon-btn h-8 w-8"
          title="new text file"
        >
          <IconFilePlus size={15} />
        </button>
        <button
          onClick={() => guardDirty(() => setDialog({ kind: "mkdir" }))}
          className="icon-btn h-8 w-8"
          title="new folder"
        >
          <IconPlus size={15} />
        </button>
        <button onClick={() => fileRef.current?.click()} className="icon-btn h-8 w-8" title="upload files">
          <IconUpload size={15} />
        </button>
        <button onClick={refresh} className="icon-btn h-8 w-8" title="refresh">
          <IconRefresh size={14} />
        </button>
        <input
          ref={fileRef}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            void uploadFiles(Array.from(e.target.files ?? []), dir ?? root);
            e.target.value = "";
          }}
        />
      </div>

      {preview && (
        <div className="flex h-10 shrink-0 items-center gap-1.5 border-b border-edge bg-surface px-2">
          <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-accent" title={preview.path}>
            {preview.name}
            {editorDirty && <span className="text-faint"> · edited</span>}
          </span>
          {editor ? (
            <>
              <button
                onClick={() => void saveEditor()}
                disabled={!editorDirty || busy}
                className="chip h-[24px] shrink-0 gap-1 text-[11px] text-accent disabled:opacity-40"
                title="save (Ctrl/Cmd+S)"
              >
                <IconSave size={12} /> save
              </button>
              <button
                onClick={() => guardDirty(() => setEditor(null))}
                className="icon-btn h-7 w-7"
                title="discard changes"
              >
                <IconX size={13} />
              </button>
            </>
          ) : (
            <>
              {preview.kind !== "image" && (
                <button
                  onClick={() => void openEditor({ name: preview.name, path: preview.path, dir: false })}
                  className="icon-btn h-7 w-7"
                  title="edit file"
                >
                  <IconEdit size={13} />
                </button>
              )}
              <button onClick={() => onInsert(preview.path)} className="chip h-[24px] shrink-0 text-[11px]">
                insert
              </button>
              <a href={fileUrl(preview.path, true)} className="icon-btn h-7 w-7" title="download">
                <IconDownload size={13} />
              </a>
              <button onClick={closePreview} className="icon-btn h-7 w-7" title="close preview">
                <IconX size={13} />
              </button>
            </>
          )}
        </div>
      )}

      {error && <div className="px-3 py-2 text-[12px] text-rose">{error}</div>}
      {busy && <div className="px-3 py-1.5 text-[11px] text-accent">working…</div>}

      <div
        className={`min-h-0 flex-1 ${editor ? "flex flex-col" : "overflow-y-auto py-1.5"} transition-colors ${
          dragOver === "__panel__" ? "bg-accent-soft" : ""
        }`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver("__panel__");
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setDragOver(null);
        }}
        onDrop={(e) => void onDrop(e, dir ?? root)}
      >
        {editor ? (
          <textarea
            autoFocus
            value={editor.draft}
            onChange={(e) => setEditor({ ...editor, draft: e.target.value })}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
                e.preventDefault();
                void saveEditor();
              }
              if (e.key === "Escape") {
                e.preventDefault();
                guardDirty(() => setEditor(null));
              }
            }}
            spellCheck={false}
            className="min-h-0 w-full flex-1 resize-none bg-transparent px-3 py-2.5 font-mono text-[12px] leading-relaxed text-ink outline-none placeholder:text-faint"
            placeholder="Start typing…"
          />
        ) : (
          <>
            {preview?.kind === "image" && (
              <div className="p-3">
                <img src={fileUrl(preview.path)} alt={preview.name} className="w-full rounded-xl border border-edge" />
              </div>
            )}
            {preview?.kind === "md" && <MdPreview path={preview.path} />}
            {preview?.kind === "text" && <TextPreview path={preview.path} />}
          </>
        )}
        {!preview &&
          items.map((entry) => (
            <div
              key={entry.path}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData("application/x-lounge-path", entry.path);
                e.dataTransfer.setData("text/plain", `${fileMention(entry.path, entry.dir)} `);
                e.dataTransfer.effectAllowed = "copyMove";
              }}
              onDragOver={entry.dir ? (e) => {
                e.preventDefault();
                e.stopPropagation();
                setDragOver(entry.path);
              } : undefined}
              onDragLeave={entry.dir ? () => setDragOver(null) : undefined}
              onDrop={entry.dir ? (e) => { e.stopPropagation(); void onDrop(e, entry.path); } : undefined}
              onClick={() => (entry.dir ? navigate(entry.path) : openFile(entry))}
              onDoubleClick={() => !entry.dir && onInsert(entry.path)}
              className={`group flex h-8 w-full cursor-pointer items-center gap-2.5 px-3 text-left text-[12.5px] transition-colors ${
                dragOver === entry.path
                  ? "bg-accent-soft text-accent"
                  : "text-muted hover:bg-surface2 hover:text-ink"
              }`}
              title={entry.dir ? entry.path : `${entry.path} — drag to a folder or the composer`}
            >
              <span className="flex h-4 w-4 shrink-0 items-center justify-center text-faint">
                {entry.dir ? <IconFolder size={14} /> : fileIcon(entry.name)}
              </span>
              <span className="min-w-0 flex-1 truncate">{entry.name}</span>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                  setMenu({ entry, x: r.right - 190, y: r.bottom + 4 });
                }}
                className="touch-visible flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-faint opacity-0 transition-opacity hover:bg-surface3 hover:text-ink group-hover:opacity-100 max-[899px]:h-8 max-[899px]:w-8"
                title="file actions"
              >
                <IconMore size={13} />
              </button>
            </div>
          ))}
        {!preview && items.length === 0 && !error && (
          <div className="px-3 py-6 text-center text-[12px] text-faint">
            empty folder — drop files here to upload
          </div>
        )}
      </div>

      {menu && (
        <FileRowMenu
          entry={menu.entry}
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          onEdit={
            !menu.entry.dir && isTextName(menu.entry.name)
              ? () => {
                  void openEditor(menu.entry);
                  setMenu(null);
                }
              : undefined
          }
          onInsert={() => {
            onInsert(menu.entry.path);
            setMenu(null);
          }}
          onRename={() => {
            setDialog({ kind: "rename", entry: menu.entry });
            setMenu(null);
          }}
          onMove={() => {
            setDialog({ kind: "move", entry: menu.entry });
            setMenu(null);
          }}
          onDelete={() => {
            setDialog({ kind: "delete", entry: menu.entry });
            setMenu(null);
          }}
        />
      )}

      {dialog?.kind === "newText" && (
        <PromptDialog
          title="New text file"
          label="File name"
          placeholder="notes.md"
          confirmLabel="Create"
          onClose={() => setDialog(null)}
          onSubmit={(name) => void createTextFile(name)}
        />
      )}
      {dialog?.kind === "mkdir" && (
        <PromptDialog
          title="New folder"
          label="Folder name"
          placeholder="documents"
          confirmLabel="Create"
          onClose={() => setDialog(null)}
          onSubmit={async (name) => {
            try {
              await fsMkdir(`${(dir ?? root).replace(/\/$/, "")}/${name}`);
              setDialog(null);
              refresh();
            } catch (e: any) {
              toast(e.message);
            }
          }}
        />
      )}
      {dialog?.kind === "rename" && (
        <PromptDialog
          title="Rename"
          label="New name"
          initial={dialog.entry.name}
          confirmLabel="Rename"
          onClose={() => setDialog(null)}
          onSubmit={async (name) => {
            try {
              await fsMove(dialog.entry.path, `${parentDir(dialog.entry.path)}/${name}`);
              setDialog(null);
              refresh();
            } catch (e: any) {
              toast(e.message);
            }
          }}
        />
      )}
      {dialog?.kind === "move" && (
        <PromptDialog
          title="Move to…"
          label="Destination folder"
          initial={parentDir(dialog.entry.path)}
          confirmLabel="Move"
          onClose={() => setDialog(null)}
          onSubmit={async (dest) => {
            try {
              await fsMove(dialog.entry.path, `${dest.replace(/\/$/, "")}/${dialog.entry.name}`);
              setDialog(null);
              refresh();
            } catch (e: any) {
              toast(e.message);
            }
          }}
        />
      )}
      {dialog?.kind === "delete" && (
        <ConfirmDialog
          title={dialog.entry.dir ? "Delete this folder?" : "Delete this file?"}
          body={
            dialog.entry.dir
              ? `${dialog.entry.name} and everything inside it will be permanently removed.`
              : `${dialog.entry.name} will be permanently removed.`
          }
          onClose={() => setDialog(null)}
          onConfirm={() => {
            void doDelete(dialog.entry);
            setDialog(null);
          }}
        />
      )}
      {discardAction && (
        <ConfirmDialog
          title="Discard unsaved changes?"
          body="This file has edits that have not been saved."
          confirmLabel="Discard"
          onClose={() => setDiscardAction(null)}
          onConfirm={() => {
            const action = discardAction;
            setDiscardAction(null);
            setEditor(null);
            action();
          }}
        />
      )}
    </div>
  );
}

function FileRowMenu({
  entry,
  x,
  y,
  onClose,
  onEdit,
  onInsert,
  onRename,
  onMove,
  onDelete,
}: {
  entry: FsEntry;
  x: number;
  y: number;
  onClose: () => void;
  onEdit?: () => void;
  onInsert: () => void;
  onRename: () => void;
  onMove: () => void;
  onDelete: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });
  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [onClose]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({
      x: Math.max(8, Math.min(x, window.innerWidth - r.width - 8)),
      y: Math.max(8, Math.min(y, window.innerHeight - r.height - 8)),
    });
  }, [x, y]);

  return createPortal(
    <div
      ref={ref}
      style={{ left: pos.x, top: pos.y }}
      className="pop-in fixed z-[110] w-48 rounded-2xl border border-edge bg-elevated p-1.5 shadow-lift"
    >
      {onEdit && <MenuItem onClick={onEdit}>Edit</MenuItem>}
      <MenuItem onClick={onInsert}>Insert path</MenuItem>
      {!entry.dir && (
        <MenuItem onClick={() => {
          const a = document.createElement("a");
          a.href = fileUrl(entry.path, true);
          a.download = "";
          a.click();
          onClose();
        }}>
          Download
        </MenuItem>
      )}
      <MenuItem onClick={onRename}>Rename</MenuItem>
      <MenuItem onClick={onMove}>Move to…</MenuItem>
      <div className="my-1 border-t border-edge" />
      <MenuItem danger onClick={onDelete}>Delete</MenuItem>
    </div>,
    document.body,
  );
}

function MenuItem({ children, onClick, danger }: { children: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button
      onClick={onClick}
      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors ${
        danger ? "text-rose hover:bg-rose/10" : "text-muted hover:bg-surface2 hover:text-ink"
      }`}
    >
      {children}
    </button>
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
  // Relative image links in a workspace note resolve against the note's folder.
  const folder = path.split("/").slice(0, -1).join("/") || "/";
  return (
    <div className="px-3 py-2 text-[12.5px] [&_.prose-lounge]:!text-[12.5px]">
      <Markdown text={text} base={folder} />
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