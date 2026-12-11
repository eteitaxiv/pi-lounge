import type { ExtensionUiRequest } from "../../../server/src/shared/protocol.ts";
import { useMemo, useState } from "react";
import { wsSend } from "../ws.ts";
import { useLounge } from "../store.ts";
import { IconCheck, IconSparkles } from "./icons.tsx";
import { parseRequest, type ParsedOption, type ParsedRequest } from "./extensionParse.ts";
import { AskPanel } from "./AskPanel.tsx";

/**
 * Extension dialogs (select / confirm / input / editor from any extension,
 * ask_user_question, settings wizards) as a non-blocking side panel.
 *
 * Option rows reply with the option string exactly as the extension sent it:
 * wizards match the answer with startsWith/===, so the display split into
 * label and detail never leaks into the reply. The pi-ete-ask fallback folds
 * options/previews into the title, so we parse those back out: clean option
 * rows (not duplicated text chips), real checkboxes for multi-select,
 * monospace previews, and a wrapping textarea for free-text answers. The
 * conversation stays visible — questions often refer to images or content
 * above.
 */

export function ExtensionBubbles({ chatId, requests }: { chatId: string; requests: ExtensionUiRequest[] }) {
  return (
    <div className="space-y-3">
      {requests.map((r) => (
        <ExtensionCard key={r.id} chatId={chatId} request={r} />
      ))}
    </div>
  );
}

function ExtensionCard({ chatId, request }: { chatId: string; request: ExtensionUiRequest }) {
  const parsed = useMemo(() => parseRequest(request), [request]);
  const respond = (response: any) => {
    useLounge.getState().resolveExtensionUi(chatId, request.id);
    wsSend({ t: "ui_response", chatId, id: request.id, response });
  };

  // pi-ete-ask's native envelope: one panel for the whole questionnaire.
  if (request.method === "ask" && request.ask) {
    return <AskPanel request={request} onRespond={respond} />;
  }

  return (
    <div className="msg-enter flex max-h-[min(72vh,640px)] flex-col overflow-hidden rounded-2xl border border-accent/35 bg-elevated shadow-lift">
      <div className="flex shrink-0 items-center gap-2 border-b border-edge bg-accent-soft px-4 py-2.5">
        <IconSparkles size={13} className="text-accent" />
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.09em] text-accent">Your assistant needs you</span>
        {(parsed.header || request.command) && (
          <span className="ml-auto rounded-full border border-accent/30 px-2 py-0.5 font-mono text-[10.5px] font-medium text-accent">
            {parsed.header ?? request.command}
          </span>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {parsed.question && (
          <div className="whitespace-pre-wrap text-[14px] leading-relaxed text-ink">{parsed.question}</div>
        )}
        {/* A confirm's message is the thing being confirmed ("Did you mean…?"
            + the model id) — it must show under the title, not instead of it. */}
        {request.message && (
          <div className="mt-1 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-muted">{request.message}</div>
        )}

        {parsed.mode === "select" && (
          <SelectOptions options={parsed.options} onPick={(opt) => respond({ value: opt.raw })} />
        )}

        {parsed.mode === "multi" && <MultiSelect parsed={parsed} onRespond={respond} />}

        {(parsed.mode === "input" || parsed.mode === "editor") && (
          <InputAnswer parsed={parsed} request={request} onRespond={respond} />
        )}

        {parsed.mode === "confirm" && (
          <div className="mt-4 flex gap-2">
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
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center justify-end gap-2 border-t border-edge px-4 py-2.5">
        <button
          onClick={() => respond({ cancelled: true })}
          className="rounded-lg px-3 py-1.5 text-[12px] text-faint transition-colors hover:text-muted"
        >
          {parsed.mode === "select" || parsed.mode === "confirm" ? "Dismiss" : "Cancel"}
        </button>
      </div>
    </div>
  );
}

/** Above this many options the list gets a filter field (catalogs run to 150+). */
const FILTER_THRESHOLD = 8;

function SelectOptions({ options, onPick }: { options: ParsedOption[]; onPick: (option: ParsedOption) => void }) {
  const [query, setQuery] = useState("");
  const filterable = options.length > FILTER_THRESHOLD;
  const needle = query.trim().toLowerCase();
  const shown = filterable && needle ? options.filter((o) => o.raw.toLowerCase().includes(needle)) : options;
  return (
    <div className="mt-3">
      {filterable && (
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            // One survivor after filtering: Enter picks it, like the terminal.
            if (e.key === "Enter" && shown.length === 1) {
              e.preventDefault();
              onPick(shown[0]);
            }
          }}
          placeholder="Type to filter…"
          className="mb-2 h-9 w-full rounded-xl border border-edge bg-surface px-3 text-[12.5px] text-ink outline-none placeholder:text-faint focus:border-accent/50"
        />
      )}
      {shown.length === 0 && (
        <div className="px-1 py-2 text-[12px] text-faint">No option matches “{query.trim()}”.</div>
      )}
      <div className="space-y-1.5">
        {shown.map((opt, i) => (
          <OptionRow key={`${i}-${opt.index}`} option={opt} onClick={() => onPick(opt)} />
        ))}
      </div>
    </div>
  );
}

function OptionRow({ option, onClick }: { option: ParsedOption; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="group block w-full rounded-xl border border-edge bg-surface px-3 py-2.5 text-left transition-colors hover:border-accent/50 hover:bg-surface2"
    >
      <span className="flex items-start gap-2.5">
        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-edge bg-surface2 text-[10.5px] font-semibold text-faint group-hover:border-accent/40 group-hover:text-accent">
          {option.index}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-medium text-ink">{option.label}</span>
          {option.description && <span className="mt-0.5 block text-[11.5px] leading-relaxed text-faint">{option.description}</span>}
        </span>
      </span>
      {option.preview && (
        <pre className="mt-2 max-h-44 overflow-auto whitespace-pre-wrap rounded-lg border border-edge bg-codebg p-2.5 font-mono text-[10.5px] leading-relaxed text-muted">
          {option.preview}
        </pre>
      )}
    </button>
  );
}

function MultiSelect({ parsed, onRespond }: { parsed: ParsedRequest; onRespond: (r: any) => void }) {
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [custom, setCustom] = useState("");
  const toggle = (i: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  };
  const submit = () => {
    const indices = [...selected].sort((a, b) => a - b);
    const parts: string[] = [];
    if (indices.length) parts.push(indices.join(","));
    if (custom.trim()) parts.push(custom.trim());
    if (!parts.length) return;
    onRespond({ value: parts.join("; ") });
  };

  return (
    <div className="mt-3">
      <div className="space-y-1.5">
        {parsed.options.map((opt) => {
          const on = selected.has(opt.index);
          return (
            <button
              key={opt.index}
              onClick={() => toggle(opt.index)}
              className={`flex w-full items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                on ? "border-accent/60 bg-accent-soft" : "border-edge bg-surface hover:border-accent/40"
              }`}
            >
              <span
                className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border ${
                  on ? "border-accent bg-accent text-accent-ink" : "border-edge-strong bg-surface2"
                }`}
              >
                {on && <IconCheck size={11} strokeWidth={3} />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-medium text-ink">{opt.label}</span>
                {opt.description && <span className="mt-0.5 block text-[11.5px] leading-relaxed text-faint">{opt.description}</span>}
              </span>
            </button>
          );
        })}
      </div>
      <input
        value={custom}
        onChange={(e) => setCustom(e.target.value)}
        placeholder="Add your own answer (optional)"
        className="mt-2.5 h-9 w-full rounded-xl border border-edge bg-surface px-3 text-[12.5px] text-ink outline-none placeholder:text-faint focus:border-accent/50"
      />
      {parsed.instructions && <div className="mt-2 text-[11px] leading-relaxed text-faint">{parsed.instructions}</div>}
      <div className="mt-3 flex justify-end">
        <button
          onClick={submit}
          disabled={selected.size === 0 && !custom.trim()}
          className="rounded-xl bg-accent px-4 py-2 text-[13px] font-semibold text-accent-ink disabled:opacity-30"
        >
          Send answer
        </button>
      </div>
    </div>
  );
}

function InputAnswer({ parsed, request, onRespond }: { parsed: ParsedRequest; request: ExtensionUiRequest; onRespond: (r: any) => void }) {
  const [value, setValue] = useState(request.prefill ?? "");
  const submit = () => {
    if (!value.trim()) return;
    onRespond({ value });
  };
  return (
    <div className="mt-3">
      {parsed.options.length > 0 && (
        <div className="mb-2.5 space-y-1 rounded-xl border border-edge bg-surface p-2.5">
          {parsed.options.map((opt) => (
            <div key={opt.index} className="text-[11.5px] text-faint">
              <span className="font-medium text-muted">{opt.index}. {opt.label}</span>
              {opt.description && <span> — {opt.description}</span>}
            </div>
          ))}
        </div>
      )}
      <textarea
        autoFocus
        value={value}
        onChange={(e) => setValue(e.target.value)}
        rows={3}
        placeholder={request.placeholder ?? "Type your answer…"}
        className="max-h-48 w-full resize-none rounded-xl border border-edge bg-surface px-3 py-2 text-[13px] leading-relaxed text-ink outline-none placeholder:text-faint focus:border-accent/50"
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
        }}
      />
      <div className="mt-2 flex items-center justify-between">
        <span className="text-[10.5px] text-faint">⌘/Ctrl + Enter to send</span>
        <button
          onClick={submit}
          disabled={!value.trim()}
          className="rounded-xl bg-accent px-4 py-2 text-[13px] font-semibold text-accent-ink disabled:opacity-30"
        >
          Send answer
        </button>
      </div>
    </div>
  );
}