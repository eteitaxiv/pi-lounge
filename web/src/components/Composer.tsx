import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from "react";
import type { ChatRef, PiCommand, UiImage } from "../../../server/src/shared/protocol.ts";
import { wsAbort, wsPrompt, wsRecallQueue, wsSend, WsRequestError } from "../ws.ts";
import { prependRecalledText } from "../drafts.ts";
import { useLounge } from "../store.ts";
import { NATIVE_COMMANDS, parseNativeCommand, runNativeCommand } from "../nativeCommands.ts";
import { fsUpload, searchFiles, type FileMatch } from "../api.ts";
import { fileMention } from "../paths.ts";
import { useEnterSends } from "../inputModality.ts";
import { withSessionLinks } from "../../../server/src/shared/reference.ts";
import { IconFile, IconFolder, IconLink, IconPaperclip, IconRecall, IconSend, IconStop, IconX } from "./icons.tsx";

const SOURCE_LABEL: Record<string, string> = {
  lounge: "Lounge",
  extension: "Extensions",
  prompt: "Prompt templates",
  skill: "Skills",
};

const EMPTY_REFS: ChatRef[] = [];
const EMPTY_STEERING: string[] = [];

async function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

async function fileToImage(file: File): Promise<UiImage> {
  return { data: await fileToBase64(file), mimeType: file.type || "image/png" };
}

/** Parse the @-mention being typed at the caret (pi-web's grammar). */
function parseMention(text: string, caret: number): { start: number; query: string; quoted: boolean } | null {
  const before = text.slice(0, caret);
  let m = /(?:^|\s)@"([^"\n]*)$/.exec(before);
  if (m) return { start: before.length - (m[1].length + 2), query: m[1], quoted: true };
  m = /(?:^|\s)@([^\s"]*)$/.exec(before);
  if (m) return { start: before.length - (m[1].length + 1), query: m[1], quoted: false };
  return null;
}

export function Composer({
  chatId,
  running,
  onSent,
  draft,
  setDraft,
  onAccepted,
}: {
  chatId: string;
  running: boolean;
  onSent?: () => void;
  draft: string;
  setDraft: (s: string) => void;
  /** Remove only the accepted submission, preserving anything typed since. */
  onAccepted: (submittedDraft: string) => void;
}) {
  const [images, setImages] = useState<UiImage[]>([]);
  const [sending, setSending] = useState(false);
  const [recalling, setRecalling] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [cmdIndex, setCmdIndex] = useState(0);
  const [cmdDismissed, setCmdDismissed] = useState(false);
  const [caret, setCaret] = useState(0);
  const [mentionDismissed, setMentionDismissed] = useState(false);
  const [mentionMatches, setMentionMatches] = useState<FileMatch[]>([]);
  const [mentionIndex, setMentionIndex] = useState(0);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const mentionListRef = useRef<HTMLDivElement>(null);
  const draftRef = useRef(draft);
  const commandInsert = useLounge((s) => s.commandInsert);
  const commands = useLounge((s) => s.commands[chatId]);
  const connected = useLounge((s) => s.connected);
  const cwd = useLounge((s) => s.views[chatId]?.cwd || s.defaultWorkspace || "~");
  const toast = useLounge((s) => s.toast);
  const refs = useLounge((s) => s.chatRefs[chatId] ?? EMPTY_REFS);
  const steering = useLounge((s) => s.views[chatId]?.queue.steering ?? EMPTY_STEERING);
  const enterSends = useEnterSends();

  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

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
  useEffect(() => {
    setCmdDismissed(false);
  }, [draft]);

  // @-mention popup: active while the caret is inside an @path token.
  const mention = useMemo(() => {
    if (mentionDismissed) return null;
    return parseMention(draft, Math.min(caret, draft.length));
  }, [draft, caret, mentionDismissed]);

  useEffect(() => {
    if (!mention) {
      setMentionMatches([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      searchFiles(cwd, mention.query)
        .then((matches) => {
          if (cancelled) return;
          setMentionMatches(matches);
          setMentionIndex(0);
        })
        .catch(() => {
          if (!cancelled) setMentionMatches([]);
        });
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [cwd, mention?.start, mention?.query]);

  const mentionOpen = !!mention && mentionMatches.length > 0;

  useEffect(() => {
    if (!mentionOpen) return;
    mentionListRef.current?.querySelector(`[data-idx="${mentionIndex}"]`)?.scrollIntoView({ block: "nearest" });
  }, [mentionIndex, mentionOpen]);

  const selectMention = (entry: FileMatch) => {
    if (!mention) return;
    const before = draft.slice(0, mention.start);
    const after = draft.slice(Math.min(caret, draft.length));
    const text = `${fileMention(entry.path, entry.isDir)} `;
    const next = before + text + after;
    const pos = before.length + text.length;
    setDraft(next);
    setMentionDismissed(true);
    setCaret(pos);
    requestAnimationFrame(() => {
      const ta = taRef.current;
      if (ta) {
        ta.focus();
        ta.setSelectionRange(pos, pos);
        setCaret(pos);
      }
    });
  };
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

  const selectCommand = (c: PiCommand) => {
    const native = c.source === "lounge" ? NATIVE_COMMANDS.find((n) => n.name === c.name) : undefined;
    if (native && !native.takesArgs) {
      const submitted = draft;
      setCmdDismissed(true);
      void runNativeCommand(chatId, native.name, "").then((handled) => {
        if (handled) onAccepted(submitted);
        taRef.current?.focus();
      });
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
    const submittedDraft = draft;
    const text = withSessionLinks(submittedDraft.trim(), refs);
    if ((!text && images.length === 0) || sending) return;
    const submittedImages = images;
    const submittedRefs = refs;
    setSending(true);
    const native = parseNativeCommand(text);
    if (native) {
      const handled = await runNativeCommand(chatId, native.name, native.args);
      if (handled) {
        onAccepted(submittedDraft);
        setImages([]);
        for (const ref of submittedRefs) useLounge.getState().removeChatRef(chatId, ref.id);
        onSent?.();
      }
      setSending(false);
      taRef.current?.focus();
      return;
    }
    if (text.startsWith("/")) useLounge.getState().noteCommandSent(chatId);
    try {
      // Keep the complete submission in place until pi has accepted it. A
      // browser socket write alone proves nothing about server delivery.
      await wsPrompt({
        chatId,
        message: text,
        images: submittedImages.length ? submittedImages : undefined,
      });
      onAccepted(submittedDraft);
      // Remove only attachments belonging to this submission; anything added
      // while confirmation was outstanding belongs to the next message.
      setImages((current) => {
        const samePrefix = submittedImages.every((image, index) => current[index] === image);
        return samePrefix ? current.slice(submittedImages.length) : current;
      });
      for (const ref of submittedRefs) useLounge.getState().removeChatRef(chatId, ref.id);
      onSent?.();
      // A command whose wizard opened a dialog is acknowledged while that
      // dialog is up: the keyboard belongs to the question, not to us.
      if (!useLounge.getState().views[chatId]?.extensionUi?.length) taRef.current?.focus();
    } catch (error: any) {
      if (error instanceof WsRequestError && error.kind === "offline") {
        toast("No connection — your message is still in the composer");
      } else if (error instanceof WsRequestError && error.kind === "unconfirmed") {
        toast("Send unconfirmed — check the chat before retrying; your message is still here");
      } else {
        toast(`${error?.message ?? "Send failed"} — your message is still in the composer`);
      }
    } finally {
      setSending(false);
    }
  };

  const restoreSteering = (messages: string[]) => {
    const recalled = messages.join("\n\n");
    if (!recalled.trim()) return;
    setDraft(prependRecalledText(draftRef.current, recalled));
    requestAnimationFrame(() => {
      const ta = taRef.current;
      if (ta) {
        ta.focus();
        ta.setSelectionRange(ta.value.length, ta.value.length);
      }
    });
  };

  const recallQueue = async () => {
    if (recalling) return;
    setRecalling(true);
    try {
      const result = await wsRecallQueue(chatId);
      restoreSteering(result.steering);
    } catch (error: any) {
      toast(error?.kind === "offline" ? "No connection — the steering queue is unchanged" : "Could not recall the steering queue");
    } finally {
      setRecalling(false);
    }
  };

  const stop = async () => {
    if (stopping) return;
    setStopping(true);
    try {
      const result = await wsAbort(chatId);
      restoreSteering(result.steering);
    } catch (error: any) {
      toast(error?.kind === "offline" ? "No connection — could not stop the turn" : "Stop unconfirmed — check the chat");
    } finally {
      setStopping(false);
    }
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionOpen) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setMentionIndex((i) => Math.min(mentionMatches.length - 1, i + 1));
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setMentionIndex((i) => Math.max(0, i - 1));
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setMentionDismissed(true);
        return;
      }
      if ((e.key === "Tab" || (enterSends && e.key === "Enter" && !e.shiftKey)) && !e.nativeEvent.isComposing) {
        const pick = mentionMatches[mentionIndex];
        if (pick) {
          e.preventDefault();
          selectMention(pick);
          return;
        }
      }
    }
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
      if ((e.key === "Tab" || (enterSends && e.key === "Enter" && !e.shiftKey)) && !e.nativeEvent.isComposing) {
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
    // Mobile: the return key is a newline, sending is the button's job.
    if (enterSends && e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  };

  const addFiles = async (files: File[]) => {
    const imageFiles = files.filter((f) => f.type.startsWith("image/"));
    const otherFiles = files.filter((f) => !f.type.startsWith("image/"));
    if (imageFiles.length) {
      const imgs = await Promise.all(imageFiles.map(fileToImage));
      setImages((prev) => [...prev, ...imgs]);
    }
    if (!otherFiles.length) return;
    // Non-image files are uploaded into the chat's workspace and referenced
    // as @-mentions, so the agent can read them with its normal tools.
    setUploading(true);
    try {
      const mentions: string[] = [];
      for (const file of otherFiles) {
        const data = await fileToBase64(file);
        const res = await fsUpload(cwd, file.name, data);
        mentions.push(`${fileMention(res.path)} `);
      }
      const current = draftRef.current;
      const sep = current && !current.endsWith("\n") && !current.endsWith(" ") ? " " : "";
      setDraft(current + sep + mentions.join(""));
      toast(`Added ${otherFiles.length} file${otherFiles.length > 1 ? "s" : ""} to the chat`);
    } catch (e: any) {
      toast(e?.message ?? "upload failed");
    } finally {
      setUploading(false);
    }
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
    const text = e.dataTransfer.getData("text/plain").trim();
    if (text) {
      const current = draftRef.current;
      const sep = current && !current.endsWith("\n") && !current.endsWith(" ") ? " " : "";
      setDraft(`${current}${sep}${text}${text.endsWith(" ") ? "" : " "}`);
    }
  };

  return (
    <div className="safe-bottom px-3 pb-3 pt-1 sm:px-4">
      <div className="mx-auto w-full max-w-3xl">
        {steering.length > 0 && (
          <section className="mb-2 overflow-hidden rounded-2xl border border-edge bg-surface/80 shadow-soft" data-steering-queue>
            <div className="flex items-center justify-between gap-3 border-b border-edge px-3 py-2">
              <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-faint">
                Queued · {steering.length}
              </span>
              <button
                onClick={() => void recallQueue()}
                disabled={recalling}
                className="flex min-h-8 items-center gap-1.5 rounded-lg border border-edge px-2.5 py-1 text-[11.5px] text-muted transition-colors hover:bg-surface2 hover:text-ink disabled:opacity-50"
                title="Return all queued steering messages to the composer"
              >
                <IconRecall size={12} />
                {recalling ? "Recalling…" : "Recall to input"}
              </button>
            </div>
            <div className="max-h-40 overflow-y-auto overscroll-contain p-1.5">
              {steering.map((text, index) => (
                <div key={`${index}:${text}`} className="flex items-start gap-2.5 rounded-xl px-2 py-1.5 text-[12.5px]">
                  <span className="mt-0.5 shrink-0 rounded-md border border-edge bg-surface2 px-1.5 py-0.5 font-mono text-[9.5px] text-faint">
                    steer
                  </span>
                  <span className="min-w-0 whitespace-pre-wrap break-words text-muted [overflow-wrap:anywhere]">{text}</span>
                </div>
              ))}
            </div>
          </section>
        )}
        {refs.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5 px-1">
            {refs.map((r) => (
              <span
                key={r.id}
                className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-edge bg-surface2 py-0.5 pl-2.5 pr-0.5 text-[12px] text-muted"
                title={`Quotes this chat into the message\n${r.file}`}
              >
                <IconLink size={12} className="shrink-0 text-accent" />
                <span className="min-w-0 truncate">{r.title}</span>
                <button
                  onClick={() => useLounge.getState().removeChatRef(chatId, r.id)}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full hover:bg-surface3 hover:text-ink"
                  aria-label={`remove ${r.title}`}
                >
                  <IconX size={11} />
                </button>
              </span>
            ))}
          </div>
        )}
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
          {mentionOpen && (
            <div className="absolute bottom-full left-0 right-0 z-30 mb-2 overflow-hidden rounded-2xl border border-edge bg-elevated shadow-lift">
              <div className="flex items-center justify-between gap-3 border-b border-edge px-3 py-1.5 text-[10.5px] text-faint">
                <span>
                  {mentionMatches.length} file{mentionMatches.length === 1 ? "" : "s"}
                </span>
                <span className="font-mono">{enterSends ? "↑↓ navigate · Tab/Enter insert · esc dismiss" : "Tap to insert · Tab completes"}</span>
              </div>
              <div ref={mentionListRef} className="max-h-[42vh] overflow-y-auto p-1.5">
                {mentionMatches.map((m, i) => (
                  <button
                    key={m.path}
                    data-idx={i}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      selectMention(m);
                    }}
                    onMouseEnter={() => setMentionIndex(i)}
                    className={`flex w-full items-center gap-2 rounded-xl px-3 py-1.5 text-left transition-colors ${
                      i === mentionIndex ? "bg-surface3" : "hover:bg-surface2"
                    }`}
                  >
                    <span className="flex h-4 w-4 shrink-0 items-center justify-center text-faint">
                      {m.isDir ? <IconFolder size={13} /> : <IconFile size={13} />}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-accent">
                      {m.path}
                      {m.isDir ? "/" : ""}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {menuOpen && (
            <div className="absolute bottom-full left-0 right-0 z-30 mb-2 overflow-hidden rounded-2xl border border-edge bg-elevated shadow-lift">
              <div className="flex items-center justify-between gap-3 border-b border-edge px-3 py-1.5 text-[10.5px] text-faint">
                <span>
                  {matches.length} command{matches.length === 1 ? "" : "s"}
                </span>
                <span className="font-mono">{enterSends ? "↑↓ navigate · Tab/Enter insert · esc dismiss" : "Tap to insert · Tab completes"}</span>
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
              Drop files or file paths
            </div>
          )}
          <textarea
            ref={taRef}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setCaret(e.target.selectionStart ?? 0);
              setMentionDismissed(false);
            }}
            onKeyDown={onKey}
            onKeyUp={(e) => setCaret((e.target as HTMLTextAreaElement).selectionStart ?? 0)}
            onClick={(e) => setCaret((e.target as HTMLTextAreaElement).selectionStart ?? 0)}
            onSelect={(e) => setCaret((e.target as HTMLTextAreaElement).selectionStart ?? 0)}
            onPaste={onPaste}
            rows={1}
            enterKeyHint={enterSends ? "send" : "enter"}
            placeholder={running ? "Steer the conversation…" : "Message your assistant…"}
            className="composer-input max-h-52 min-h-[52px] w-full resize-none bg-transparent px-4 pb-1 pt-3.5 text-[15px] leading-relaxed text-ink outline-none placeholder:text-faint"
          />
          <div className="flex items-center gap-1.5 px-2.5 pb-2.5">
            <button
              onClick={() => fileRef.current?.click()}
              className="icon-btn h-10 w-10 sm:h-8 sm:w-8"
              title="attach files or images"
            >
              <IconPaperclip size={16} />
            </button>
            <input
              ref={fileRef}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                void addFiles(Array.from(e.target.files ?? []));
                e.target.value = "";
              }}
            />
            <span className="hidden text-[11px] text-faint sm:inline">
              {uploading
                ? "uploading…"
                : sending
                  ? "Waiting for Lounge to accept…"
                  : running
                    ? enterSends
                      ? "Enter queues a steering message"
                      : "Steer queues into the current turn"
                    : enterSends
                      ? "Enter to send · Shift+Enter for a new line · / commands · @ files"
                      : "Enter for a new line · / commands · @ files"}
            </span>
            <div className="ml-auto flex items-center gap-2">
              {running && (
                <button
                  onClick={() => void stop()}
                  disabled={stopping}
                  className="flex h-10 items-center gap-1.5 rounded-xl border border-edge bg-surface2 px-3 text-[12.5px] font-medium text-ink transition-colors hover:border-rose/50 hover:text-rose disabled:opacity-50 sm:h-8"
                  title="stop"
                >
                  <IconStop size={12} />
                  {stopping ? "Stopping…" : "Stop"}
                </button>
              )}
              <button
                onClick={() => void send()}
                disabled={sending || (!draft.trim() && images.length === 0 && refs.length === 0)}
                className={`flex h-10 items-center justify-center gap-1.5 rounded-xl bg-accent text-accent-ink shadow-soft transition-all hover:brightness-105 active:scale-95 disabled:opacity-25 disabled:shadow-none sm:h-8 ${
                  running ? "px-3 text-[12.5px] font-semibold" : "w-10 sm:w-8"
                }`}
                title={running ? "steer" : "send"}
              >
                <IconSend size={15} strokeWidth={2.2} />
                {running ? (sending ? "Sending…" : "Steer") : null}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
