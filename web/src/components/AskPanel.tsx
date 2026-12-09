import { useState } from "react";
import type {
  AskAnswer,
  AskQuestion,
  AskQuestionnaire,
  ExtensionUiRequest,
} from "../../../server/src/shared/protocol.ts";
import { serializeAskAnswers } from "../../../server/src/shared/ask-envelope.ts";
import { IconCheck, IconSparkles } from "./icons.tsx";

/**
 * Native pi-ete-ask panel: the whole questionnaire in one card.
 *
 * Single-select questions use radio-like option rows plus a "Type something."
 * textarea; multi-select questions use real checkboxes plus an optional custom
 * answer. One Submit sends every answer through the envelope; Decline cancels
 * the questionnaire. The conversation stays visible behind the panel.
 */

type Draft =
  | { kind: "option"; optionIndex: number }
  | { kind: "custom"; text: string }
  | { kind: "multi"; selected: number[]; text: string };

export function AskPanel({
  request,
  onRespond,
}: {
  request: ExtensionUiRequest;
  onRespond: (response: any) => void;
}) {
  const ask = request.ask as AskQuestionnaire;
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const [error, setError] = useState<string | null>(null);

  const setDraft = (index: number, draft: Draft) => {
    setError(null);
    setDrafts((prev) => ({ ...prev, [index]: draft }));
  };

  const buildAnswers = (): AskAnswer[] | null => {
    const answers: AskAnswer[] = [];
    for (let i = 0; i < ask.questions.length; i++) {
      const q = ask.questions[i];
      const draft = drafts[i];
      if (q.multiSelect) {
        const selected = draft?.kind === "multi" ? draft.selected : [];
        const text = draft?.kind === "multi" ? draft.text.trim() : "";
        if (selected.length === 0 && !text) return null;
        answers.push({
          questionIndex: i,
          question: q.question,
          kind: "multi",
          answer: text || null,
          selected: selected.map((index) => q.options[index]?.label).filter(Boolean),
        });
        continue;
      }
      if (draft?.kind === "option") {
        const option = q.options[draft.optionIndex];
        if (!option) return null;
        answers.push({
          questionIndex: i,
          question: q.question,
          kind: "option",
          answer: option.label,
          ...(option.preview ? { preview: option.preview } : {}),
        });
        continue;
      }
      if (draft?.kind === "custom" && draft.text.trim()) {
        answers.push({
          questionIndex: i,
          question: q.question,
          kind: "custom",
          answer: draft.text.trim(),
        });
        continue;
      }
      return null;
    }
    return answers;
  };

  const submit = () => {
    const answers = buildAnswers();
    if (!answers) {
      setError("Answer every question, or decline.");
      return;
    }
    onRespond({ value: serializeAskAnswers(answers) });
  };

  return (
    <div
      className="msg-enter flex max-h-[min(78vh,720px)] flex-col overflow-hidden rounded-2xl border border-accent/35 bg-elevated shadow-lift"
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
      }}
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-edge bg-accent-soft px-4 py-2.5">
        <IconSparkles size={13} className="text-accent" />
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.09em] text-accent">
          Your assistant needs you
        </span>
        <span className="ml-auto text-[10px] font-medium text-accent/80">
          {ask.questions.length} question{ask.questions.length === 1 ? "" : "s"}
        </span>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3">
        {ask.questions.map((q, i) => (
          <QuestionBlock
            key={i}
            index={i}
            question={q}
            draft={drafts[i]}
            onDraft={(draft) => setDraft(i, draft)}
          />
        ))}
      </div>

      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-edge px-4 py-2.5">
        <span className="text-[10.5px] text-faint">
          {error ? <span className="text-rose">{error}</span> : "⌘/Ctrl + Enter to send"}
        </span>
        <div className="flex items-center gap-2">
          <button
            onClick={() => onRespond({ cancelled: true })}
            className="rounded-lg px-3 py-1.5 text-[12px] text-faint transition-colors hover:text-muted"
          >
            Decline
          </button>
          <button
            onClick={submit}
            className="rounded-xl bg-accent px-4 py-2 text-[13px] font-semibold text-accent-ink disabled:opacity-30"
          >
            Send answers
          </button>
        </div>
      </div>
    </div>
  );
}

function QuestionBlock({
  index,
  question,
  draft,
  onDraft,
}: {
  index: number;
  question: AskQuestion;
  draft: Draft | undefined;
  onDraft: (draft: Draft) => void;
}) {
  return (
    <div className="rounded-xl border border-edge bg-surface/60 p-3">
      <div className="flex items-start gap-2">
        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-edge bg-surface2 text-[10.5px] font-semibold text-faint">
          {index + 1}
        </span>
        <div className="min-w-0 flex-1">
          {question.header && (
            <span className="mb-1 inline-block rounded-full border border-accent/30 px-2 py-0.5 text-[10px] font-medium text-accent">
              {question.header}
            </span>
          )}
          <div className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-ink">{question.question}</div>
        </div>
      </div>

      {question.multiSelect ? (
        <MultiOptions question={question} draft={draft} onDraft={onDraft} />
      ) : (
        <SingleOptions question={question} draft={draft} onDraft={onDraft} />
      )}
    </div>
  );
}

function optionBody(label: string, description: string) {
  return (
    <span className="min-w-0 flex-1">
      <span className="block text-[13px] font-medium text-ink">{label}</span>
      {description && <span className="mt-0.5 block text-[11.5px] leading-relaxed text-faint">{description}</span>}
    </span>
  );
}

function Preview({ text }: { text: string }) {
  return (
    <pre className="mt-2 max-h-44 overflow-auto whitespace-pre-wrap rounded-lg border border-edge bg-codebg p-2.5 font-mono text-[10.5px] leading-relaxed text-muted">
      {text}
    </pre>
  );
}

function SingleOptions({
  question,
  draft,
  onDraft,
}: {
  question: AskQuestion;
  draft: Draft | undefined;
  onDraft: (draft: Draft) => void;
}) {
  const custom = draft?.kind === "custom" ? draft.text : "";
  return (
    <div className="mt-2.5 space-y-1.5">
      {question.options.map((option, index) => {
        const on = draft?.kind === "option" && draft.optionIndex === index;
        return (
          <button
            key={index}
            onClick={() => onDraft({ kind: "option", optionIndex: index })}
            className={`group block w-full rounded-xl border px-3 py-2.5 text-left transition-colors ${
              on ? "border-accent/60 bg-accent-soft" : "border-edge bg-surface hover:border-accent/40 hover:bg-surface2"
            }`}
          >
            <span className="flex items-start gap-2.5">
              <span
                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-[10.5px] font-semibold ${
                  on ? "border-accent bg-accent text-accent-ink" : "border-edge bg-surface2 text-faint"
                }`}
              >
                {on ? <IconCheck size={11} strokeWidth={3} /> : index + 1}
              </span>
              {optionBody(option.label, option.description)}
            </span>
            {option.preview && <Preview text={option.preview} />}
          </button>
        );
      })}
      <div
        className={`rounded-xl border px-3 py-2.5 transition-colors ${
          draft?.kind === "custom" ? "border-accent/60 bg-accent-soft" : "border-edge bg-surface"
        }`}
      >
        <div className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-faint">Type something.</div>
        <textarea
          value={custom}
          onChange={(e) => onDraft({ kind: "custom", text: e.target.value })}
          rows={2}
          placeholder="Your own answer…"
          className="max-h-40 w-full resize-none rounded-lg border border-edge bg-surface2 px-2.5 py-2 text-[12.5px] leading-relaxed text-ink outline-none placeholder:text-faint focus:border-accent/50"
        />
      </div>
    </div>
  );
}

function MultiOptions({
  question,
  draft,
  onDraft,
}: {
  question: AskQuestion;
  draft: Draft | undefined;
  onDraft: (draft: Draft) => void;
}) {
  const selected = draft?.kind === "multi" ? draft.selected : [];
  const text = draft?.kind === "multi" ? draft.text : "";
  const toggle = (index: number) => {
    const next = selected.includes(index)
      ? selected.filter((i) => i !== index)
      : [...selected, index].sort((a, b) => a - b);
    onDraft({ kind: "multi", selected: next, text });
  };
  return (
    <div className="mt-2.5">
      <div className="space-y-1.5">
        {question.options.map((option, index) => {
          const on = selected.includes(index);
          return (
            <button
              key={index}
              onClick={() => toggle(index)}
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
              {optionBody(option.label, option.description)}
            </button>
          );
        })}
      </div>
      <input
        value={text}
        onChange={(e) => onDraft({ kind: "multi", selected, text: e.target.value })}
        placeholder="Add your own answer (optional)"
        className="mt-2.5 h-9 w-full rounded-xl border border-edge bg-surface px-3 text-[12.5px] text-ink outline-none placeholder:text-faint focus:border-accent/50"
      />
    </div>
  );
}