import { useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from "react";
import type { UiImage } from "../../../server/src/shared/protocol.ts";
import { wsSend } from "../ws.ts";
import { IconPaperclip, IconSend, IconStop, IconX } from "./icons.tsx";

async function fileToImage(file: File): Promise<UiImage> {
  const data: string = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = reject;
    r.readAsDataURL(file);
  });
  return { data, mimeType: file.type || "image/png" };
}

export function Composer({
  chatId,
  running,
  onSent,
  draft,
  setDraft,
}: {
  chatId: string;
  running: boolean;
  onSent?: () => void;
  draft: string;
  setDraft: (s: string) => void;
}) {
  const [images, setImages] = useState<UiImage[]>([]);
  const [sending, setSending] = useState(false);
  const [dragging, setDragging] = useState(false);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const send = async () => {
    const text = draft.trim();
    if ((!text && images.length === 0) || sending) return;
    setSending(true);
    wsSend({ t: "prompt", chatId, message: text, images: images.length ? images : undefined });
    setDraft("");
    setImages([]);
    setSending(false);
    onSent?.();
    taRef.current?.focus();
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  };

  const addFiles = async (files: File[]) => {
    const imgs = await Promise.all(files.filter((f) => f.type.startsWith("image/")).map(fileToImage));
    if (imgs.length) setImages((prev) => [...prev, ...imgs]);
  };

  const onPaste = async (e: ClipboardEvent) => {
    const files = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith("image/"));
    if (files.length) {
      e.preventDefault();
      await addFiles(files);
    }
  };

  const onDrop = async (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const files = Array.from(e.dataTransfer.files);
    if (files.length) {
      await addFiles(files);
      return;
    }
    const path = e.dataTransfer.getData("text/plain");
    if (path) setDraft(draft + (draft && !draft.endsWith("\n") ? "\n" : "") + path);
  };

  return (
    <div className="safe-bottom px-3 pb-3 pt-1 sm:px-4">
      <div className="mx-auto w-full max-w-3xl">
        {images.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-2 px-1">
            {images.map((img, i) => (
              <div key={i} className="group relative msg-enter">
                <img
                  src={`data:${img.mimeType};base64,${img.data}`}
                  alt=""
                  className="h-16 rounded-xl border border-edge object-cover shadow-soft"
                />
                <button
                  onClick={() => setImages((prev) => prev.filter((_, j) => j !== i))}
                  className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full border border-edge bg-surface3 text-muted shadow-soft transition-colors hover:text-ink"
                  aria-label="remove image"
                >
                  <IconX size={11} />
                </button>
              </div>
            ))}
          </div>
        )}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => void onDrop(e)}
          className={`relative rounded-[20px] border bg-surface/90 shadow-lift backdrop-blur-xl transition-colors ${
            dragging ? "border-accent/70 bg-accent-soft" : "border-edge-strong"
          }`}
        >
          {dragging && (
            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-[20px] border-2 border-dashed border-accent/60 bg-base/70 text-[13px] font-medium text-accent">
              Drop images or file paths
            </div>
          )}
          <textarea
            ref={taRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKey}
            onPaste={onPaste}
            rows={1}
            placeholder={running ? "Steer the conversation…" : "Message your assistant…"}
            className="max-h-52 min-h-[52px] w-full resize-none bg-transparent px-4 pb-1 pt-3.5 text-[15px] leading-relaxed text-ink outline-none placeholder:text-faint"
          />
          <div className="flex items-center gap-1.5 px-2.5 pb-2.5">
            <button
              onClick={() => fileRef.current?.click()}
              className="icon-btn h-8 w-8"
              title="attach images"
            >
              <IconPaperclip size={16} />
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => {
                void addFiles(Array.from(e.target.files ?? []));
                e.target.value = "";
              }}
            />
            <span className="hidden text-[11px] text-faint sm:inline">
              {running ? "Enter queues a steering message" : "Enter to send · Shift+Enter for a new line"}
            </span>
            <div className="ml-auto flex items-center gap-2">
              {running ? (
                <button
                  onClick={() => wsSend({ t: "abort", chatId })}
                  className="flex h-8 items-center gap-1.5 rounded-xl border border-edge bg-surface2 px-3 text-[12.5px] font-medium text-ink transition-colors hover:border-rose/50 hover:text-rose"
                  title="stop"
                >
                  <IconStop size={12} />
                  Stop
                </button>
              ) : (
                <button
                  onClick={() => void send()}
                  disabled={!draft.trim() && images.length === 0}
                  className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent text-accent-ink shadow-soft transition-all hover:brightness-105 active:scale-95 disabled:opacity-25 disabled:shadow-none"
                  title="send"
                >
                  <IconSend size={15} strokeWidth={2.2} />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}