import type { UiMessage } from "./protocol.ts";

type AssistantMessage = Extract<UiMessage, { kind: "assistant" }>;

/** Stable identity for one block in a rendered transcript. */
export function answerBlockKey(messageId: string, blockIndex: number): string {
  return `${messageId}:${blockIndex}`;
}

/**
 * Personal bookkeeping may happen after the real answer has already been
 * written. Reads are allowed in the chain because a failed write can make the
 * agent inspect another file; at least one mutation is required below.
 */
function isBookkeepingTool(name: string): boolean {
  return /^knowledge_/.test(name) || /^mnemosyne_(remember|recall|forget|stats|sleep)$/.test(name);
}

function isBookkeepingMutation(name: string): boolean {
  return /^knowledge_(write|edit|move|delete)$/.test(name) || /^mnemosyne_(remember|forget)$/.test(name);
}

function defaultAnswerIndexes(msg: AssistantMessage): number[] {
  let lastTool = -1;
  msg.blocks.forEach((block, index) => {
    if (block.type === "toolCall") lastTool = index;
  });
  return msg.blocks.flatMap((block, index) =>
    block.type === "text" && index > lastTool && block.text.trim() ? [index] : [],
  );
}

function textForIndexes(msg: AssistantMessage, indexes: number[]): string {
  return indexes
    .flatMap((index) => {
      const block = msg.blocks[index];
      return block?.type === "text" ? [block.text] : [];
    })
    .join("\n\n")
    .trim();
}

/**
 * Find a substantive answer written immediately before a trailing chain of
 * knowledge/memory work. This is intentionally structural, not an LLM guess:
 * every intervening tool must be bookkeeping, at least one must mutate state,
 * and the eventual text must be brief relative to the earlier answer.
 */
function deferredAnswerIndexes(
  assistants: AssistantMessage[],
  candidateIndex: number,
  finalIndex: number,
  finalAnswerIndexes: number[],
): number[] | null {
  const candidate = assistants[candidateIndex];
  const final = assistants[finalIndex];
  const finalText = textForIndexes(final, finalAnswerIndexes);
  if (!finalText || finalText.length > 240) return null;

  let lastText = -1;
  candidate.blocks.forEach((block, index) => {
    if (block.type === "text" && block.text.trim()) lastText = index;
  });
  if (lastText < 0) return null;

  // Keep adjacent text blocks together, but never reach backwards across a
  // tool call or thinking block to promote unrelated working prose.
  const indexes = [lastText];
  for (let index = lastText - 1; index >= 0; index--) {
    const block = candidate.blocks[index];
    if (block.type !== "text" || !block.text.trim()) break;
    indexes.unshift(index);
  }
  const candidateText = textForIndexes(candidate, indexes);
  if (candidateText.length < 400 || candidateText.length < finalText.length * 2) return null;

  const interveningTools: string[] = [];
  for (const block of candidate.blocks.slice(lastText + 1)) {
    if (block.type === "toolCall") interveningTools.push(block.name);
  }
  for (let index = candidateIndex + 1; index < finalIndex; index++) {
    for (const block of assistants[index].blocks) {
      if (block.type === "toolCall") interveningTools.push(block.name);
    }
  }
  const firstFinalAnswer = Math.min(...finalAnswerIndexes);
  for (const block of final.blocks.slice(0, firstFinalAnswer)) {
    if (block.type === "toolCall") interveningTools.push(block.name);
  }

  if (!interveningTools.some(isBookkeepingMutation)) return null;
  if (!interveningTools.every(isBookkeepingTool)) return null;
  return indexes;
}

/**
 * Compute the text blocks that render expanded as answers. Normally this is
 * the text after each assistant message's final tool call. The sole exception
 * repairs the answer → knowledge/memory write → "Noted…" pattern, where the
 * acknowledgement would otherwise replace the real answer in the UI.
 *
 * Turns are delimited by user messages so an earlier conversation can never
 * affect the classification of a later answer.
 */
export function answerBlockKeys(messages: UiMessage[]): Set<string> {
  const keys = new Set<string>();

  const classifyTurn = (turn: UiMessage[]) => {
    const assistants = turn.filter((message): message is AssistantMessage => message.kind === "assistant");
    const candidates = assistants.map(defaultAnswerIndexes);
    candidates.forEach((indexes, assistantIndex) => {
      for (const blockIndex of indexes) keys.add(answerBlockKey(assistants[assistantIndex].id, blockIndex));
    });

    let finalIndex = -1;
    for (let index = candidates.length - 1; index >= 0; index--) {
      if (candidates[index].length > 0) {
        finalIndex = index;
        break;
      }
    }
    if (finalIndex <= 0) return;

    for (let candidateIndex = finalIndex - 1; candidateIndex >= 0; candidateIndex--) {
      const deferred = deferredAnswerIndexes(assistants, candidateIndex, finalIndex, candidates[finalIndex]);
      if (!deferred) continue;
      for (const blockIndex of candidates[finalIndex]) {
        keys.delete(answerBlockKey(assistants[finalIndex].id, blockIndex));
      }
      for (const blockIndex of deferred) keys.add(answerBlockKey(assistants[candidateIndex].id, blockIndex));
      return;
    }
  };

  let turn: UiMessage[] = [];
  for (const message of messages) {
    if (message.kind === "user") {
      classifyTurn(turn);
      turn = [];
    } else {
      turn.push(message);
    }
  }
  classifyTurn(turn);
  return keys;
}
