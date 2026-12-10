import { useEffect, useMemo } from "react";
import AnsiToHtml from "ansi-to-html";
import type { CustomUiScreen } from "../../../server/src/shared/protocol.ts";
import { useLounge } from "../store.ts";
import { wsSend } from "../ws.ts";
import { IconTerminal, IconX } from "./icons.tsx";

/** Browser key → terminal sequence, for extensions that draw their own UI. */
function keyToSequence(e: KeyboardEvent): string | null {
  if (e.ctrlKey && !e.altKey && !e.metaKey) {
    const k = e.key.toLowerCase();
    if (k === "c") return "\x03";
    if (k === "d") return "\x04";
    if (k === "l") return "\x0c";
    if (k === "z") return "\x1a";
    if (k === "[") return "\x1b";
    if (k === "\\") return "\x1c";
    return null;
  }
  if (e.metaKey || e.altKey) return null;
  switch (e.key) {
    case "Enter":
      return "\r";
    case "Escape":
      return "\x1b";
    case "Tab":
      return e.shiftKey ? "\x1b[Z" : "\t";
    case "Backspace":
      return "\x7f";
    case "ArrowUp":
      return "\x1b[A";
    case "ArrowDown":
      return "\x1b[B";
    case "ArrowRight":
      return "\x1b[C";
    case "ArrowLeft":
      return "\x1b[D";
    case "Home":
      return "\x1b[H";
    case "End":
      return "\x1b[F";
    case "PageUp":
      return "\x1b[5~";
    case "PageDown":
      return "\x1b[6~";
    case "Delete":
      return "\x1b[3~";
    default:
      return e.key.length === 1 ? e.key : null;
  }
}

/**
 * A terminal-only extension UI captured by the bridge. The extension's own
 * component renders the screen; we display its ANSI output and forward keys
 * back to it, so commands like /token-burden work without a terminal pane.
 */
export function CustomUiDialog({ chatId, screen }: { chatId: string; screen: CustomUiScreen }) {
  const html = useMemo(() => {
    if (!screen.lines?.length) return "";
    const convert = new AnsiToHtml({ fg: "#edeef2", bg: "transparent", escapeXML: true });
    return convert.toHtml(screen.lines.join("\n"));
  }, [screen.lines]);

  // Fit the panel to the TUI's own width — a captured 80-column overlay
  // should not float in a 1100px box with a dead right half.
  const cols = useMemo(() => {
    if (!screen.lines?.length) return 60;
    let max = 0;
    for (const line of screen.lines) {
      const plain = line.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "");
      max = Math.max(max, [...plain].length);
    }
    return Math.max(24, Math.min(max, 160));
  }, [screen.lines]);

  function close() {
    wsSend({ t: "custom_ui_input", chatId, id: screen.id, close: true });
    useLounge.getState().dismissCustomUi(chatId, screen.id);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (screen.readOnly) {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          close();
        }
        return;
      }
      // The panel is a terminal surface: swallow keys while it is open.
      e.preventDefault();
      e.stopPropagation();
      const seq = keyToSequence(e);
      if (seq !== null) wsSend({ t: "custom_ui_input", chatId, id: screen.id, data: seq });
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [chatId, screen.id, screen.readOnly]);

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm fade-in" onClick={close} />
      <div className="pop-in relative flex max-h-[88vh] w-full min-w-0 max-w-[96vw] flex-col overflow-hidden rounded-2xl border border-edge bg-elevated shadow-lift sm:w-auto sm:min-w-[320px]">
        <div className="flex h-11 shrink-0 items-center gap-2 border-b border-edge px-4">
          <IconTerminal size={14} className="text-accent" />
          <span className="text-[12.5px] font-medium text-ink">{screen.title ?? "Command UI"}</span>
          <span className="hidden text-[11px] text-faint sm:inline">
            {screen.readOnly ? "read-only view · Esc to close" : "keys are forwarded to the extension"}
          </span>
          <button onClick={close} className="icon-btn ml-auto h-7 w-7" title="close">
            <IconX size={14} />
          </button>
        </div>
        {screen.error ? (
          <div className="p-4 text-[12.5px] text-rose">{screen.error}</div>
        ) : (
          <pre
            className="min-h-0 min-w-0 flex-1 overflow-auto bg-codebg p-3 font-mono text-[11.5px] leading-[1.45] text-ink"
            style={{ width: `calc(${cols}ch + 1.5rem + 2px)` }}
            dangerouslySetInnerHTML={{ __html: html }}
          />
        )}
      </div>
    </div>
  );
}