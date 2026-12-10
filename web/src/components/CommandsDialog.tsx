import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import type { PiCommand } from "../../../server/src/shared/protocol.ts";
import { useLounge } from "../store.ts";
import { wsSend } from "../ws.ts";
import { NATIVE_COMMANDS } from "../nativeCommands.ts";
import { IconHelp, IconScroll, IconSearch, IconSparkles, IconTerminal, IconX } from "./icons.tsx";

const isMac =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);

const SOURCE_LABEL: Record<string, string> = {
  lounge: "Lounge",
  extension: "Extension commands",
  prompt: "Prompt templates",
  skill: "Skills",
};

function sourceIcon(source: string) {
  if (source === "lounge") return <IconSparkles size={13} />;
  if (source === "extension") return <IconTerminal size={13} />;
  if (source === "skill") return <IconSparkles size={13} />;
  return <IconScroll size={13} />;
}

/**
 * The ? panel: every slash command pi discovered for this chat, plus the
 * app's own keyboard shortcuts. Picking a command runs it (or inserts it
 * when it needs arguments).
 */
export function CommandsDialog({
  chatId,
  onClose,
  onRun,
}: {
  chatId: string | null;
  onClose: () => void;
  onRun: (name: string, source: string) => void;
}) {
  const commands = useLounge((s) => (chatId ? s.commands[chatId] : undefined));
  const [q, setQ] = useState("");

  useEffect(() => {
    if (chatId) wsSend({ t: "commands", chatId });
  }, [chatId]);

  const filtered = useMemo(() => {
    const all = [
      ...(chatId
        ? NATIVE_COMMANDS.map((c) => ({
            name: c.name,
            description: c.usage ? `${c.description} — ${c.usage}` : c.description,
            source: "lounge",
          }))
        : []),
      ...(commands ?? []),
    ];
    const needle = q.trim().toLowerCase();
    if (!needle) return all;
    return all.filter(
      (c) => c.name.toLowerCase().includes(needle) || c.description?.toLowerCase().includes(needle),
    );
  }, [commands, q, chatId]);

  const groups = useMemo(() => {
    const map = new Map<string, PiCommand[]>();
    for (const c of filtered) {
      const key = c.source || "extension";
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(c);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [filtered]);

  return createPortal(
    <div className="keyboard-dialog fixed inset-0 z-[70] flex items-start justify-center px-4 pt-[10vh]" onMouseDown={onClose}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm fade-in" />
      <div
        className="pop-in relative flex max-h-[78vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-edge bg-elevated shadow-lift"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex h-12 shrink-0 items-center gap-2.5 border-b border-edge px-4">
          <IconHelp size={16} className="text-accent" />
          <span className="text-[13.5px] font-medium text-ink">Commands & shortcuts</span>
          <button onClick={onClose} className="icon-btn ml-auto h-8 w-8" title="close">
            <IconX size={15} />
          </button>
        </div>

        {chatId && (
          <div className="flex items-center gap-2.5 border-b border-edge px-4">
            <IconSearch size={15} className="shrink-0 text-faint" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && onClose()}
              placeholder="Filter commands…"
              className="h-11 w-full bg-transparent text-[13.5px] text-ink outline-none placeholder:text-faint"
            />
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {!chatId && (
            <div className="px-3 py-6 text-center text-[12.5px] leading-relaxed text-faint">
              Open a live chat to browse the slash commands pi loaded for it.
            </div>
          )}
          {chatId && !commands && (
            <div className="px-3 py-2 text-center text-[11px] text-faint">loading pi commands…</div>
          )}
          {chatId && commands && filtered.length === 0 && (
            <div className="px-3 py-6 text-center text-[12.5px] text-faint">no matching commands</div>
          )}
          {groups.map(([source, list]) => (
            <div key={source} className="mb-2">
              <div className="flex items-center gap-1.5 px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-faint">
                {sourceIcon(source)}
                {SOURCE_LABEL[source] ?? source}
                <span className="ml-auto font-normal normal-case tracking-normal">{list.length}</span>
              </div>
              {list.map((c) => (
                <button
                  key={`${source}-${c.name}`}
                  onClick={() => onRun(c.name, c.source)}
                  className="block w-full rounded-xl px-3 py-2 text-left transition-colors hover:bg-surface2"
                  title={c.sourceInfo?.path ?? c.name}
                >
                  <div className="flex items-baseline gap-2">
                    <span className="font-mono text-[12.5px] text-accent">/{c.name}</span>
                    {c.sourceInfo?.scope && (
                      <span className="text-[9.5px] uppercase tracking-wider text-faint">{c.sourceInfo.scope}</span>
                    )}
                  </div>
                  {c.description && <div className="mt-0.5 text-[12px] leading-relaxed text-muted">{c.description}</div>}
                </button>
              ))}
            </div>
          ))}
        </div>

        <div className="shrink-0 space-y-2 border-t border-edge px-4 py-3 text-[11px] leading-relaxed text-faint">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <span className="flex items-center gap-1">
              <span className="kbd">{isMac ? "⌘" : "Ctrl"}</span>
              <span className="kbd">K</span> search
            </span>
            <span className="flex items-center gap-1"><span className="kbd">↵</span> send</span>
            <span className="flex items-center gap-1"><span className="kbd">Shift</span><span className="kbd">↵</span> new line</span>
            <span className="flex items-center gap-1"><span className="kbd">esc</span> close</span>
          </div>
          <p>
            Commands run in the active chat. Terminal-only extension UIs (like{" "}
            <span className="font-mono text-muted">/token-burden</span>) are captured and rendered here — your keys are
            forwarded to the extension.
          </p>
        </div>
      </div>
    </div>,
  document.body
  );
}
