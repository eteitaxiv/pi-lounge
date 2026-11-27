import { useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import type { UiImage } from "../../../server/src/shared/protocol.ts";
import { wsSend } from "../ws.ts";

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

  const onPaste = async (e: ClipboardEvent) => {
    const files = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith("image/"));
    if (files.length) {
      e.preventDefault();
      const imgs = await Promise.all(files.map(fileToImage));
      setImages((prev) => [...prev, ...imgs]);
    }
  };

  const onFiles = async (files: FileList | null) => {
    if (!files) return;
    const imgs = await Promise.all(Array.from(files).filter((f) => f.type.startsWith("image/")).map(fileToImage));
    setImages((prev) => [...prev, ...imgs]);
  };

  return (
    <div className="safe-bottom px-3">
      <div className="mx-auto w-full max-w-3xl">
        {images.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-2">
            {images.map((img, i) => (
              <div key={i} className="group relative">
                <img src={`data:${img.mimeType};base64,${img.data}`} alt="" className="h-16 rounded-lg border border-edge" />
                <button
                  onClick={() => setImages((prev) => prev.filter((_, j) => j !== i))}
                  className="absolute -right-1.5 -top-1.5 h-5 w-5 rounded-full bg-surface3 text-xs text-muted hover:text-ink"
                  aria-label="remove image"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="flex items-end gap-2 rounded-2xl border border-edge bg-surface/80 p-2 backdrop-blur-md">
          <button
            onClick={() => fileRef.current?.click()}
            className="shrink-0 rounded-xl px-2.5 py-2 text-muted transition-colors hover:bg-surface2 hover:text-ink"
            title="attach images"
          >
            📎
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              void onFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <textarea
            ref={taRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKey}
            onPaste={onPaste}
            rows={1}
            placeholder={running ? "Queue a steering message… (Enter)" : "Message pi…"}
            className="max-h-48 min-h-[2.4rem] flex-1 resize-none bg-transparent px-1 py-2 text-[15px] leading-relaxed outline-none placeholder:text-faint"
          />
          {running ? (
            <button
              onClick={() => wsSend({ t: "abort", chatId })}
              className="shrink-0 rounded-xl bg-surface3 px-3.5 py-2 text-sm text-ink transition-colors hover:bg-edge"
              title="stop"
            >
              ■
            </button>
          ) : (
            <button
              onClick={() => void send()}
              disabled={!draft.trim() && images.length === 0}
              className="shrink-0 rounded-xl bg-accent px-3.5 py-2 text-sm font-medium text-base transition-opacity disabled:opacity-30"
              title="send"
            >
              ↑
            </button>
          )}
        </div>
        <div className="h-1" />
      </div>
    </div>
  );
}
