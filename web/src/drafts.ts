export interface DraftMeta {
  cwd?: string | null;
  title?: string | null;
  sessionFile?: string | null;
}

export interface DraftEntry extends Required<DraftMeta> {
  chatId: string;
  text: string;
  updatedAt: number;
}

export interface DraftStorage {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const PREFIX = "lounge.draft.";
const FLUSH_MS = 250;

function clone(entry: DraftEntry): DraftEntry {
  return { ...entry };
}

function validEntry(value: unknown): DraftEntry | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.chatId !== "string" || !raw.chatId || typeof raw.text !== "string" || !raw.text.trim()) return null;
  return {
    chatId: raw.chatId,
    text: raw.text,
    updatedAt: typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0,
    cwd: typeof raw.cwd === "string" ? raw.cwd : null,
    title: typeof raw.title === "string" ? raw.title : null,
    sessionFile: typeof raw.sessionFile === "string" ? raw.sessionFile : null,
  };
}

/**
 * Per-chat composer drafts. Memory is always current; localStorage is a
 * write-through copy flushed shortly after typing and synchronously on
 * pagehide/hide. Deletes are immediate so an accepted or discarded draft can
 * never resurrect on a quick reload.
 */
export class DraftStore {
  private entries = new Map<string, DraftEntry>();
  private pending = new Set<string>();
  private loaded = false;
  private timer: ReturnType<typeof setTimeout> | null = null;

  private storage: DraftStorage | null;
  private now: () => number;

  constructor(storage: DraftStorage | null, now: () => number = Date.now) {
    this.storage = storage;
    this.now = now;
  }

  private load(): void {
    if (this.loaded) return;
    this.loaded = true;
    if (!this.storage) return;
    for (let i = 0; i < this.storage.length; i++) {
      const key = this.storage.key(i);
      if (!key?.startsWith(PREFIX)) continue;
      try {
        const entry = validEntry(JSON.parse(this.storage.getItem(key) ?? "null"));
        if (entry) this.entries.set(entry.chatId, entry);
      } catch {
        /* A corrupt draft is ignored, never allowed to break the app shell. */
      }
    }
  }

  get(chatId: string): DraftEntry | null {
    this.load();
    const entry = this.entries.get(chatId);
    return entry ? clone(entry) : null;
  }

  list(): DraftEntry[] {
    this.load();
    return [...this.entries.values()].map(clone).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  save(chatId: string, text: string, meta: DraftMeta = {}): DraftEntry | null {
    this.load();
    if (!text.trim()) {
      this.remove(chatId);
      return null;
    }
    const previous = this.entries.get(chatId);
    const entry: DraftEntry = {
      chatId,
      text,
      updatedAt: this.now(),
      cwd: meta.cwd !== undefined ? meta.cwd : previous?.cwd ?? null,
      title: meta.title !== undefined ? meta.title : previous?.title ?? null,
      sessionFile: meta.sessionFile !== undefined ? meta.sessionFile : previous?.sessionFile ?? null,
    };
    this.entries.set(chatId, entry);
    this.schedule(chatId);
    return clone(entry);
  }

  updateMeta(chatId: string, meta: DraftMeta): boolean {
    this.load();
    const previous = this.entries.get(chatId);
    if (!previous) return false;
    const next: DraftEntry = {
      ...previous,
      cwd: meta.cwd !== undefined ? meta.cwd : previous.cwd,
      title: meta.title !== undefined ? meta.title : previous.title,
      sessionFile: meta.sessionFile !== undefined ? meta.sessionFile : previous.sessionFile,
    };
    if (next.cwd === previous.cwd && next.title === previous.title && next.sessionFile === previous.sessionFile) return false;
    this.entries.set(chatId, next);
    this.schedule(chatId);
    return true;
  }

  move(previousChatId: string, nextChatId: string): DraftEntry | null {
    this.load();
    if (previousChatId === nextChatId) return this.get(nextChatId);
    const previous = this.entries.get(previousChatId);
    if (!previous) return this.get(nextChatId);
    const target = this.entries.get(nextChatId);
    const next: DraftEntry = {
      ...previous,
      chatId: nextChatId,
      text: target ? `${previous.text}\n\n${target.text}` : previous.text,
      updatedAt: this.now(),
    };
    this.remove(previousChatId);
    this.entries.set(nextChatId, next);
    this.schedule(nextChatId);
    return clone(next);
  }

  remove(chatId: string): void {
    this.load();
    this.entries.delete(chatId);
    this.pending.delete(chatId);
    try {
      this.storage?.removeItem(PREFIX + chatId);
    } catch {
      /* Memory still reflects the deliberate deletion. */
    }
  }

  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const pending = [...this.pending];
    this.pending.clear();
    if (!this.storage) return;
    for (const chatId of pending) {
      const entry = this.entries.get(chatId);
      const key = PREFIX + chatId;
      if (!entry) {
        try { this.storage.removeItem(key); } catch { /* best effort */ }
        continue;
      }
      try {
        this.storage.setItem(key, JSON.stringify(entry));
      } catch {
        // Never leave an older stored version to masquerade as the current one.
        try { this.storage.removeItem(key); } catch { /* best effort */ }
      }
    }
  }

  private schedule(chatId: string): void {
    this.pending.add(chatId);
    // Do not postpone an already scheduled flush during continuous typing.
    if (this.timer === null) this.timer = setTimeout(() => this.flush(), FLUSH_MS);
  }
}

function browserStorage(): DraftStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export const drafts = new DraftStore(browserStorage());

let flushListenersInstalled = false;
export function installDraftFlushListeners(): void {
  if (flushListenersInstalled || typeof window === "undefined") return;
  flushListenersInstalled = true;
  window.addEventListener("pagehide", () => drafts.flush());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") drafts.flush();
  });
}

/** Remove only the accepted submission; typing added while it was out survives. */
export function withoutSubmittedText(current: string, submitted: string): string {
  if (current === submitted) return "";
  if (submitted && current.startsWith(submitted)) return current.slice(submitted.length).replace(/^(\r?\n){1,2}/, "");
  return current;
}

/** Recalled queue text goes before newer writing, never over it. */
export function prependRecalledText(current: string, recalled: string): string {
  if (!recalled.trim()) return current;
  if (!current.trim()) return recalled;
  return `${recalled}\n\n${current}`;
}
