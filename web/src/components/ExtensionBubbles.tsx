import type { ExtensionUiRequest } from "../../../server/src/shared/protocol.ts";
import { useState } from "react";
import { wsSend } from "../ws.ts";
import { useLounge } from "../store.ts";
import { IconSparkles } from "./icons.tsx";

/**
 * Extension dialogs (ask_user_question etc.) as first-class chat bubbles.
 * The agent is blocked until we answer — always show these prominently.
 */
export function ExtensionBubbles({ chatId, requests }: { chatId: string; requests: ExtensionUiRequest[] }) {
  return (
    <div className="space-y-3">
      {requests.map((r) => (
        <ExtensionBubble key={r.id} chatId={chatId} request={r} />
      ))}
    </div>
  );
}

function ExtensionBubble({ chatId, request }: { chatId: string; request: ExtensionUiRequest }) {
  const [value, setValue] = useState(request.prefill ?? "");
  const respond = (response: any) => {
    // Retire the card immediately; the server also broadcasts uiDone so
    // other tabs/devices drop it too.
    useLounge.getState().resolveExtensionUi(chatId, request.id);
    wsSend({ t: "ui_response", chatId, id: request.id, response });
  };

  return (
    <div className="msg-enter mx-auto w-full max-w-lg rounded-2xl border border-accent/35 bg-accent-soft p-4 shadow-glow">
      <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-accent">
        <IconSparkles size={13} /> Your assistant needs you
      </div>
      {request.title && <div className="mb-1 text-[14.5px] font-semibold text-ink">{request.title}</div>}
      {request.message && <div className="mb-3 text-[13px] leading-relaxed text-muted">{request.message}</div>}

      {request.method === "select" && (
        <div className="flex flex-wrap items-center gap-2">
          {(request.options ?? []).map((opt) => (
            <button
              key={opt}
              onClick={() => respond({ value: opt })}
              className="rounded-xl border border-edge bg-surface px-3.5 py-2 text-[13px] text-ink transition-colors hover:border-accent/60 hover:bg-surface2"
            >
              {opt}
            </button>
          ))}
          <button
            onClick={() => respond({ cancelled: true })}
            className="rounded-xl px-3 py-2 text-[12px] text-faint transition-colors hover:text-muted"
          >
            Dismiss
          </button>
        </div>
      )}

      {request.method === "confirm" && (
        <div className="flex gap-2">
          <button
            onClick={() => respond({ confirmed: true })}
            className="rounded-xl bg-accent px-4 py-2 text-[13px] font-semibold text-accent-ink"
          >
            Yes
          </button>
          <button
            onClick={() => respond({ confirmed: false })}
            className="rounded-xl border border-edge bg-surface px-4 py-2 text-[13px] text-muted hover:text-ink"
          >
            No
          </button>
          <button
            onClick={() => respond({ cancelled: true })}
            className="rounded-xl px-3 py-2 text-[12px] text-faint transition-colors hover:text-muted"
          >
            Dismiss
          </button>
        </div>
      )}

      {(request.method === "input" || request.method === "editor") && (
        <div className="space-y-2">
          {request.method === "editor" ? (
            <textarea
              value={value}
              onChange={(e) => setValue(e.target.value)}
              rows={5}
              placeholder={request.placeholder}
              className="w-full rounded-xl border border-edge bg-surface px-3 py-2 text-[13px] text-ink outline-none focus:border-accent/50"
            />
          ) : (
            <input
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={request.placeholder}
              className="w-full rounded-xl border border-edge bg-surface px-3 py-2 text-[13px] text-ink outline-none focus:border-accent/50"
              onKeyDown={(e) => {
                if (e.key === "Enter") respond({ value });
              }}
            />
          )}
          <div className="flex gap-2">
            <button
              onClick={() => respond({ value })}
              className="rounded-xl bg-accent px-4 py-2 text-[13px] font-semibold text-accent-ink"
            >
              Send
            </button>
            <button
              onClick={() => respond({ cancelled: true })}
              className="rounded-xl border border-edge bg-surface px-4 py-2 text-[13px] text-muted hover:text-ink"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}