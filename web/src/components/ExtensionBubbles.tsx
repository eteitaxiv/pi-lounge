import type { ExtensionUiRequest } from "../../../server/src/shared/protocol.ts";
import { useState } from "react";
import { wsSend } from "../ws.ts";

/**
 * Extension dialogs (ask_user_question etc.) as first-class chat bubbles.
 * The agent is blocked until we answer — always show these prominently.
 */
export function ExtensionBubbles({ chatId, requests }: { chatId: string; requests: ExtensionUiRequest[] }) {
  return (
    <>
      {requests.map((r) => (
        <ExtensionBubble key={r.id} chatId={chatId} request={r} />
      ))}
    </>
  );
}

function ExtensionBubble({ chatId, request }: { chatId: string; request: ExtensionUiRequest }) {
  const [value, setValue] = useState(request.prefill ?? "");
  const respond = (response: any) => wsSend({ t: "ui_response", chatId, id: request.id, response });

  return (
    <div className="mx-auto w-full max-w-md rounded-2xl border border-accent/40 bg-accent-soft px-4 py-3">
      {request.title && <div className="mb-1 text-sm font-semibold text-ink">{request.title}</div>}
      {request.message && <div className="mb-3 text-[13px] leading-relaxed text-muted">{request.message}</div>}

      {request.method === "select" && (
        <div className="flex flex-wrap gap-2">
          {(request.options ?? []).map((opt) => (
            <button
              key={opt}
              onClick={() => respond({ value: opt })}
              className="rounded-full border border-edge bg-surface2 px-3.5 py-1.5 text-[13px] text-ink transition-colors hover:border-accent/60"
            >
              {opt}
            </button>
          ))}
        </div>
      )}

      {request.method === "confirm" && (
        <div className="flex gap-2">
          <button
            onClick={() => respond({ confirmed: true })}
            className="rounded-lg bg-accent px-4 py-1.5 text-[13px] font-medium text-base"
          >
            Yes
          </button>
          <button
            onClick={() => respond({ confirmed: false })}
            className="rounded-lg border border-edge bg-surface2 px-4 py-1.5 text-[13px] text-muted hover:text-ink"
          >
            No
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
              className="w-full rounded-lg border border-edge bg-surface px-3 py-2 text-[13px] text-ink outline-none focus:border-accent/50"
            />
          ) : (
            <input
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={request.placeholder}
              className="w-full rounded-lg border border-edge bg-surface px-3 py-2 text-[13px] text-ink outline-none focus:border-accent/50"
              onKeyDown={(e) => {
                if (e.key === "Enter") respond({ value });
              }}
            />
          )}
          <div className="flex gap-2">
            <button onClick={() => respond({ value })} className="rounded-lg bg-accent px-4 py-1.5 text-[13px] font-medium text-base">
              Send
            </button>
            <button
              onClick={() => respond({ cancelled: true })}
              className="rounded-lg border border-edge bg-surface2 px-4 py-1.5 text-[13px] text-muted hover:text-ink"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
