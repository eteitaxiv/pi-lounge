/**
 * LF-only JSONL framing for the pi RPC protocol.
 *
 * Never use Node's `readline` on protocol streams: it also splits on
 * U+2028 and U+2029, which are legal inside JSON strings. We split on
 * the LF byte (0x0A) only, and strip an optional preceding CR.
 */
export class LineSplitter {
  private buffer = Buffer.alloc(0);

  /** Feed a chunk; returns zero or more complete lines (LF stripped). */
  push(chunk: Buffer): string[] {
    this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);
    const lines: string[] = [];
    // Split on LF bytes only.
    let idx: number;
    while ((idx = this.buffer.indexOf(0x0a)) !== -1) {
      let end = idx;
      // Strip optional preceding CR.
      if (end > 0 && this.buffer[end - 1] === 0x0d) end--;
      lines.push(this.buffer.subarray(0, end).toString("utf-8"));
      this.buffer = this.buffer.subarray(idx + 1);
    }
    return lines;
  }

  /** Any trailing partial line (without terminator). */
  flush(): string | null {
    if (this.buffer.length === 0) return null;
    let end = this.buffer.length;
    if (end > 0 && this.buffer[end - 1] === 0x0d) end--;
    const line = this.buffer.subarray(0, end).toString("utf-8");
    this.buffer = Buffer.alloc(0);
    return line.length > 0 ? line : null;
  }
}
