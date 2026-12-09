/**
 * Reasoning-reading continuity.
 *
 * A live thinking panel is a scrollbox of its own. When the message settles,
 * answer-first rendering would replace it with a collapsed pill — losing the
 * reader's line and letting the outer transcript yank them to the answer
 * below. This module remembers which thinking blocks the user is actually
 * reading (scrolled up from the live edge), their exact scroll offset and
 * their viewport anchor, so the settled render can put the same panel back
 * in the same place. Only the header colour changes.
 *
 * Keys are stable across the streaming → settled transition:
 * `${chatId}::a${assistantOrdinal}::b${blockIndex}`.
 */

import { useSyncExternalStore } from "react";

export interface ReadingEntry {
  /** Scrolled up inside the panel — the outer transcript must not follow. */
  reading: boolean;
  /** Keep this panel expanded (as a done LiveThinking) after settling. */
  preserved: boolean;
  /** Inner <pre> scroll offset. */
  scrollTop: number;
  /** Panel's getBoundingClientRect().top at the last measurement. */
  anchorTop: number;
}

const entries = new Map<string, ReadingEntry>();
const listeners = new Set<() => void>();

export function readingKey(chatId: string, assistantOrdinal: number, blockIndex: number): string {
  return `${chatId}::a${assistantOrdinal}::b${blockIndex}`;
}

export function getReading(key: string): ReadingEntry | undefined {
  return entries.get(key);
}

export function isPreserved(key: string): boolean {
  return entries.get(key)?.preserved ?? false;
}

export function patchReading(key: string, patch: Partial<ReadingEntry>): void {
  const prev = entries.get(key) ?? { reading: false, preserved: false, scrollTop: 0, anchorTop: 0 };
  const next = { ...prev, ...patch };
  if (
    prev.reading === next.reading &&
    prev.preserved === next.preserved &&
    prev.scrollTop === next.scrollTop &&
    prev.anchorTop === next.anchorTop
  ) {
    return;
  }
  entries.set(key, next);
  emit();
}

/** Release the outer-scroll lock without collapsing the preserved panel. */
export function clearReadingLock(key: string): void {
  const prev = entries.get(key);
  if (!prev?.reading) return;
  entries.set(key, { ...prev, reading: false });
  emit();
}

export function clearChatReadingLocks(chatId: string): void {
  const prefix = `${chatId}::`;
  let changed = false;
  for (const [key, entry] of entries) {
    if (key.startsWith(prefix) && entry.reading) {
      entries.set(key, { ...entry, reading: false });
      changed = true;
    }
  }
  if (changed) emit();
}

export function hasReadingLock(chatId: string): boolean {
  const prefix = `${chatId}::`;
  for (const [key, entry] of entries) {
    if (key.startsWith(prefix) && entry.reading) return true;
  }
  return false;
}

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Reactive boolean for the active chat's outer scroll container. */
export function useReadingLock(chatId: string | null): boolean {
  return useSyncExternalStore(
    subscribe,
    () => (chatId ? hasReadingLock(chatId) : false),
    () => false,
  );
}

// Anchor restoration moves the outer scroller programmatically. Its scroll
// event must not be mistaken for the user taking over (which releases the
// reading lock) or for a stick-to-bottom change.
let programmaticUntil = 0;

export function noteProgrammaticScroll(ms = 200): void {
  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  programmaticUntil = now + ms;
}

export function isProgrammaticScroll(): boolean {
  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  return now < programmaticUntil;
}