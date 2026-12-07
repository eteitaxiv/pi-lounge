import { spawn, type ChildProcess } from "node:child_process";
import { LineSplitter } from "./framing.ts";

export interface RpcRecord {
  type: string;
  [key: string]: any;
}

export interface PiChildHandlers {
  /** Any non-response protocol record: session events, extension_ui_request, etc. */
  onRecord?: (record: RpcRecord) => void;
  onExit?: (code: number | null, signal: NodeJS.Signals | null) => void;
  /** Spawn failure or protocol-level child error. */
  onError?: (err: Error) => void;
  /** stderr lines — diagnostics only, never protocol. */
  onStderr?: (line: string) => void;
}

/**
 * One live `pi --mode rpc` child process.
 *
 * Protocol invariants respected here (see pi docs rpc.md):
 * - stdout is split on LF bytes only (LineSplitter, never readline).
 * - commands are correlated by id, not order.
 * - a successful `prompt` response only means "accepted"; run completion
 *   is signalled by `agent_settled` in the event stream.
 * - stderr is never parsed as protocol.
 */
export class PiChild {
  readonly proc: ChildProcess;
  private splitter = new LineSplitter();
  private pending = new Map<string, { resolve: (data: any) => void; reject: (err: Error) => void }>();
  private seq = 0;
  private exited = false;
  private exitWaiters: Array<(code: number | null) => void> = [];

  private handlers: PiChildHandlers;

  constructor(
    piBin: string,
    args: string[],
    cwd: string,
    handlers: PiChildHandlers,
    extraEnv: Record<string, string> = {},
  ) {
    this.handlers = handlers;
    this.proc = spawn(piBin, ["--mode", "rpc", ...args], {
      cwd,
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1", ...extraEnv },
    });

    this.proc.stdout!.on("data", (chunk: Buffer) => {
      for (const line of this.splitter.push(chunk)) this.handleLine(line);
    });
    this.proc.stdout!.on("end", () => {
      const tail = this.splitter.flush();
      if (tail) this.handleLine(tail);
    });
    this.proc.stderr!.on("data", (chunk: Buffer) => {
      for (const line of chunk.toString("utf-8").split("\n")) {
        if (line.trim()) this.handlers.onStderr?.(line);
      }
    });
    this.proc.on("error", (err) => {
      this.handlers.onError?.(err);
    });
    this.proc.on("exit", (code, signal) => {
      if (this.exited) return;
      this.exited = true;
      const err = new Error(`pi exited (code=${code} signal=${signal})`);
      for (const { reject } of this.pending.values()) reject(err);
      this.pending.clear();
      this.handlers.onExit?.(code ?? null, signal);
      for (const w of this.exitWaiters) w(code ?? -1);
      this.exitWaiters = [];
    });
  }

  private handleLine(line: string) {
    if (!line.trim()) return;
    let record: RpcRecord;
    try {
      record = JSON.parse(line);
    } catch {
      this.handlers.onError?.(new Error(`Unparseable RPC line: ${line.slice(0, 200)}`));
      return;
    }
    if (record.type === "response") {
      const id = record.id;
      if (id && this.pending.has(id)) {
        const p = this.pending.get(id)!;
        this.pending.delete(id);
        if (record.success) p.resolve(record.data);
        else p.reject(new Error(record.error ?? `command ${record.command} failed`));
      }
      return;
    }
    // Session events, extension UI requests, etc.
    this.handlers.onRecord?.(record);
  }

  /** Send a command; resolves with the response `data`, rejects on failure. */
  send(command: RpcRecord): Promise<any> {
    if (this.exited) return Promise.reject(new Error("pi child has exited"));
    const id = command.id ?? `lounge-${++this.seq}`;
    const payload = JSON.stringify({ ...command, id });
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.proc.stdin!.write(payload + "\n", (err) => {
        if (err) {
          this.pending.delete(id);
          reject(err);
        }
      });
    });
  }

  /** Send a record that expects no response (e.g. extension_ui_response). */
  sendRaw(record: RpcRecord): void {
    if (this.exited) return;
    this.proc.stdin!.write(JSON.stringify(record) + "\n");
  }

  get hasExited(): boolean {
    return this.exited;
  }

  /** Graceful shutdown: close stdin (orderly), then SIGTERM after a grace period. */
  async shutdown(graceMs = 5000): Promise<void> {
    if (this.exited) return;
    const exited = new Promise<void>((resolve) => {
      this.proc.once("exit", () => resolve());
      this.exitWaiters.push(() => resolve());
    });
    try {
      this.proc.stdin!.end();
    } catch {
      /* already closed */
    }
    const timer = setTimeout(() => {
      if (!this.exited) {
        try {
          this.proc.kill("SIGTERM");
        } catch {
          /* gone */
        }
      }
    }, graceMs);
    await exited;
    clearTimeout(timer);
  }

  kill(): void {
    if (!this.exited) {
      try {
        this.proc.kill("SIGKILL");
      } catch {
        /* gone */
      }
    }
  }
}
