import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from "react";
import type { PiCommand, UiImage } from "../../../server/src/shared/protocol.ts";
import { wsSend, startNewChat } from "../ws.ts";
import { useLounge } from "../store.ts";
import { NATIVE_COMMANDS, lastAssistantText, parseNativeCommand } from "../nativeCommands.ts";
import { IconPaperclip, IconSend, IconStop, IconX } from "./icons.tsx";

const SOURCE_LABEL: Record<string, string> = {
  lounge: "Lounge",
  extension: "Extensions",
  prompt: "Prompt templates",
  skill: "Skills",
};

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
  const [cmdIndex, setCmdIndex] = useState(0);
  const [cmdDismissed, setCmdDismissed] = useState(false);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const commandInsert = useLounge((s) => s.commandInsert);
  const commands = useLounge((s) => s.commands[chatId]);
  const connected = useLounge((s) => s.connected);

  // Load this chat's slash commands (extension commands, templates, skills).
  useEffect(() => {
    if (connected) wsSend({ t: "commands", chatId });
  }, [chatId, connected]);

  // Header ? → drop the chosen slash command into the composer.
  useEffect(() => {
    if (!commandInsert || commandInsert.chatId !== chatId) return;
    const base = draft.replace(/\s*$/, "");
    setDraft(base ? `${base} ${commandInsert.text}` : commandInsert.text);
    useLounge.getState().clearCommandInsert();
    taRef.current?.focus();
    // The nonce makes each insertion a distinct request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commandInsert]);

  // Inline / menu: active only while typing the command name (no spaces yet).
  useEffect(() => setCmdDismissed(false), [draft]);
  const slashQuery = useMemo(() => {
    if (cmdDismissed) return null;
    const m = /^\/(\S*)$/.exec(draft);
    return m ? m[1].toLowerCase() : null;
  }, [draft, cmdDismissed]);

  const matches = useMemo(() => {
    if (slashQuery === null) return [];
    const all: PiCommand[] = [
      ...NATIVE_COMMANDS.map((c) => ({
        name: c.name,
        description: c.usage ? `${c.description} — ${c.usage}` : c.description,
        source: "lounge",
      })),
      ...(commands ?? []),
    ];
    const q = slashQuery;
    const rank = (c: PiCommand) => {
      const name = c.name.toLowerCase();
      const bare = c.source === "skill" && name.startsWith("skill:") ? name.slice(6) : name;
      if (name === q || bare === q) return 0;
      if (name.startsWith(q) || bare.startsWith(q)) return 1;
      if (name.includes(q) || bare.includes(q)) return 2;
      return 3;
    };
    return all
      .map((c) => ({ c, r: rank(c) }))
      .filter((x) => x.r < 3 || (x.c.description ?? "").toLowerCase().includes(q))
      .sort((a, b) => a.r - b.r || a.c.name.localeCompare(b.c.name))
      .map((x) => x.c);
  }, [commands, slashQuery]);

  const grouped = useMemo(() => {
    const map = new Map<string, { command: PiCommand; index: number }[]>();
    matches.forEach((command, index) => {
      const key = command.source || "extension";
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push({ command, index });
    });
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [matches]);

  const menuOpen = slashQuery !== null && matches.length > 0;

  useEffect(() => setCmdIndex(0), [slashQuery]);
  useEffect(() => {
    if (!menuOpen) return;
    listRef.current?.querySelector(`[data-idx="${cmdIndex}"]`)?.scrollIntoView({ block: "nearest" });
  }, [cmdIndex, menuOpen]);

  const runNative = async (name: string, args: string) => {
    const toast = useLounge.getState().toast;
    switch (name) {
      case "new":
        startNewChat();
        useLounge.getState().setAppView("chats");
        return;
      case "compact":
        wsSend({ t: "compact", chatId, instructions: args || undefined });
        toast(args ? "Compacting with custom instructions…" : "Compacting context…");
        return;
      case "name":
        if (!args) {
          toast("Usage: /name <new name>");
          return;
        }
        wsSend({ t: "rename", chatId, name: args });
        toast(`Renaming chat to “${args}”`);
        return;
      case "session": {
        const stats = useLounge.getState().views[chatId]?.stats;
        if (!stats) {
          wsSend({ t: "stats", chatId });
          toast("No stats yet — send a message first.");
          return;
        }
        const pct = stats.contextUsage?.percent;
        toast(
          `${stats.totalMessages} messages · ${stats.tokens.total.toLocaleString()} tokens${
            pct != null ? ` · context ${Math.round(pct)}%` : ""
          } · $${stats.cost.toFixed(2)}`,
        );
        return;
      }
      case "copy": {
        const text = lastAssistantText(useLounge.getState().views[chatId]?.messages ?? []);
        if (!text) {
          toast("No assistant answer to copy");
          return;
        }
        try {
          await navigator.clipboard.writeText(text);
          toast("Copied last assistant answer");
        } catch {
          toast("Copy failed");
        }
        return;
      }
      case "export":
        wsSend({ t: "export_html", chatId });
        toast("Exporting standalone HTML…");
        return;
    }
  };

  const selectCommand = (c: PiCommand) => {
    const native = c.source === "lounge" ? NATIVE_COMMANDS.find((n) => n.name === c.name) : undefined;
    if (native && !native.takesArgs) {
      setDraft("");
      setCmdDismissed(true);
      void runNative(native.name, "");
      taRef.current?.focus();
      return;
    }
    setDraft(`/${c.name} `);
    setCmdDismissed(true);
    requestAnimationFrame(() => {
      const ta = taRef.current;
      if (ta) {
        ta.focus();
        ta.setSelectionRange(ta.value.length, ta.value.length);
      }
    });
  };

  const send = async () => {
    const text = draft.trim();
    if ((!text && images.length === 0) || sending) return;
    setSending(true);
    const native = parseNativeCommand(text);
    if (native) {
      setDraft("");
      setImages([]);
      setSending(false);
      void runNative(native.name, native.args);
      onSent?.();
      taRef.current?.focus();
      return;
    }
    if (text.startsWith("/")) useLounge.getState().noteCommandSent(chatId);
    wsSend({ t: "prompt", chatId, message: text, images: images.length ? images : undefined });
    setDraft("");
    setImages([]);
    setSending(false);
    onSent?.();
    taRef.current?.focus();
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (menuOpen) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setCmdIndex((i) => Math.min(matches.length - 1, i + 1));
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setCmdIndex((i) => Math.max(0, i - 1));
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setCmdDismissed(true);
        return;
      }
      if ((e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) && !e.nativeEvent.isComposing) {
        const pick = matches[cmdIndex];
        if (pick) {
          const exact = draft.trim().toLowerCase() === `/${pick.name.toLowerCase()}`;
          // Exact command + Enter runs it; Tab (or a partial name) completes.
          if (e.key === "Tab" || !exact) {
            e.preventDefault();
            selectCommand(pick);
            return;
          }
        }
      }
    }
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
          {menuOpen && (
            <div className="absolute bottom-full left-0 right-0 z-30 mb-2 overflow-hidden rounded-2xl border border-edge bg-elevated shadow-lift">
              <div className="flex items-center justify-between gap-3 border-b border-edge px-3 py-1.5 text-[10.5px] text-faint">
                <span>
                  {matches.length} command{matches.length === 1 ? "" : "s"}
                </span>
                <span className="font-mono">↑↓ navigate · Tab/Enter insert · esc dismiss</span>
              </div>
              <div ref={listRef} className="max-h-[42vh] overflow-y-auto p-1.5">
                {grouped.map(([source, items]) => (
                  <div key={source} className="mb-1 last:mb-0">
                    <div className="px-2.5 pb-1 pt-1.5 text-[9.5px] font-semibold uppercase tracking-[0.08em] text-faint">
                      {SOURCE_LABEL[source] ?? source}
                    </div>
                    {items.map(({ command, index }) => (
                      <button
                        key={`${source}-${command.name}`}
                        data-idx={index}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          selectCommand(command);
                        }}
                        onMouseEnter={() => setCmdIndex(index)}
                        className={`block w-full rounded-xl px-3 py-1.5 text-left transition-colors ${
                          index === cmdIndex ? "bg-surface3" : "hover:bg-surface2"
                        }`}
                      >
                        <span className="font-mono text-[12.5px] text-accent">/{command.name}</span>
                        {command.description && (
                          <span className="mt-0.5 line-clamp-2 block text-[11.5px] leading-snug text-muted">
                            {command.description}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          )}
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
              {running ? "Enter queues a steering message" : "Enter to send · Shift+Enter for a new line · / commands"}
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
