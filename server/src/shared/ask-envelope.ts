/**
 * pi-ete-ask envelope: one questionnaire in a single select title.
 *
 * Request title:  ⟦pi-ete-ask:v1⟧\n<JSON { questions }>
 * Answer value:   ⟦pi-ete-ask:answer:v1⟧\n<JSON { answers }>
 *
 * Pure and dependency-free so the server, the web client, and tests share
 * exactly the same wire format.
 */
import type { AskAnswer, AskQuestion, AskQuestionnaire } from "./protocol.ts";

export const ASK_ENVELOPE_PREFIX = "⟦pi-ete-ask:v1⟧";
export const ASK_ANSWER_PREFIX = "⟦pi-ete-ask:answer:v1⟧";

export function isAskEnvelopeTitle(title: unknown): title is string {
  return typeof title === "string" && title.startsWith(ASK_ENVELOPE_PREFIX);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseQuestion(value: unknown): AskQuestion | null {
  if (!isRecord(value)) return null;
  const { header, question, options, multiSelect } = value;
  if (typeof header !== "string" || typeof question !== "string" || !Array.isArray(options)) return null;
  const parsedOptions = [];
  for (const raw of options) {
    if (!isRecord(raw)) return null;
    const { label, description, preview } = raw;
    if (typeof label !== "string" || typeof description !== "string") return null;
    if (preview !== undefined && typeof preview !== "string") return null;
    parsedOptions.push({
      label,
      description,
      ...(preview !== undefined ? { preview: preview as string } : {}),
    });
  }
  if (multiSelect !== undefined && typeof multiSelect !== "boolean") return null;
  return {
    header,
    question,
    options: parsedOptions,
    ...(multiSelect !== undefined ? { multiSelect: multiSelect as boolean } : {}),
  };
}

export function parseAskEnvelope(title: unknown): AskQuestionnaire | null {
  if (!isAskEnvelopeTitle(title)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(title.slice(ASK_ENVELOPE_PREFIX.length).trim());
  } catch {
    return null;
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.questions)) return null;
  const questions: AskQuestion[] = [];
  for (const raw of parsed.questions) {
    const question = parseQuestion(raw);
    if (!question) return null;
    questions.push(question);
  }
  return { questions };
}

export function serializeAskAnswers(answers: AskAnswer[]): string {
  return `${ASK_ANSWER_PREFIX}\n${JSON.stringify({ answers })}`;
}