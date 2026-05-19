import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";

export type EntryRole = "user" | "assistant" | "system" | "event";

export interface ConversationEntry {
  id: string;
  role: EntryRole;
  content: string;
  timestamp: string;
  source?: string;
  meta?: Record<string, unknown>;
}

export type StreamEvent =
  | { type: "entry"; entry: ConversationEntry }
  | { type: "delta"; stream_id: string; role: "assistant"; text: string; subagent?: boolean }
  | { type: "stream_start"; stream_id: string; role: "assistant" }
  | { type: "stream_end"; stream_id: string }
  | { type: "tool_use"; stream_id: string; name: string; input: any; subagent?: boolean }
  | { type: "tool_result"; stream_id: string; output: string; subagent?: boolean }
  | { type: "subagent_started"; stream_id: string; name: string }
  | { type: "agent_error"; stream_id: string; error: string };

export class ConversationStore extends EventEmitter {
  private entries: ConversationEntry[] = [];
  private filePath: string;
  private fileOffset = 0;
  private writeLock: Promise<void> = Promise.resolve();
  private watcher?: fs.FSWatcher;
  private reloadTimer?: NodeJS.Timeout;

  constructor(filePath: string) {
    super();
    this.filePath = filePath;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    if (!fs.existsSync(filePath)) {
      fs.writeFileSync(filePath, "");
    }
    this.loadFromDisk();
    this.startWatch();
  }

  private loadFromDisk() {
    const stat = fs.statSync(this.filePath);
    const text = fs.readFileSync(this.filePath, "utf8");
    this.fileOffset = stat.size;
    this.entries = [];
    for (const line of text.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        this.entries.push(JSON.parse(trimmed));
      } catch {}
    }
  }

  private startWatch() {
    this.watcher = fs.watch(this.filePath, () => {
      if (this.reloadTimer) clearTimeout(this.reloadTimer);
      this.reloadTimer = setTimeout(() => this.readTail(), 50);
    });
  }

  private readTail() {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(this.filePath);
    } catch {
      return;
    }
    if (stat.size < this.fileOffset) {
      // file truncated/rotated - full reload
      this.loadFromDisk();
      this.emit("reset");
      return;
    }
    if (stat.size === this.fileOffset) return;

    const fd = fs.openSync(this.filePath, "r");
    const length = stat.size - this.fileOffset;
    const buf = Buffer.alloc(length);
    fs.readSync(fd, buf, 0, length, this.fileOffset);
    fs.closeSync(fd);
    this.fileOffset = stat.size;

    const text = buf.toString("utf8");
    for (const line of text.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const entry = JSON.parse(trimmed) as ConversationEntry;
        if (this.entries.some((e) => e.id === entry.id)) continue;
        this.entries.push(entry);
        this.emit("event", { type: "entry", entry } satisfies StreamEvent);
      } catch {}
    }
  }

  getAll(): ConversationEntry[] {
    return this.entries.slice();
  }

  broadcast(event: StreamEvent) {
    this.emit("event", event);
  }

  async append(
    input: Omit<ConversationEntry, "id" | "timestamp"> & Partial<Pick<ConversationEntry, "id" | "timestamp">>,
  ): Promise<ConversationEntry> {
    const entry: ConversationEntry = {
      id: input.id ?? randomUUID(),
      role: input.role,
      content: input.content,
      timestamp: input.timestamp ?? new Date().toISOString(),
      source: input.source,
      meta: input.meta,
    };

    const line = JSON.stringify(entry) + "\n";
    const next = this.writeLock.then(
      () =>
        new Promise<void>((resolve, reject) => {
          fs.appendFile(this.filePath, line, (err) => {
            if (err) reject(err);
            else {
              this.fileOffset += Buffer.byteLength(line, "utf8");
              this.entries.push(entry);
              resolve();
            }
          });
        }),
    );
    this.writeLock = next.catch(() => {});
    await next;

    this.emit("event", { type: "entry", entry } satisfies StreamEvent);
    return entry;
  }

  formatHistory(): string {
    if (this.entries.length === 0) return "";
    return this.entries
      .map((e) => {
        const tag =
          e.role === "user" ? "USER" :
          e.role === "assistant" ? "ASSISTANT" :
          e.role === "event" ? `EVENT${e.source ? `:${e.source}` : ""}` :
          "SYSTEM";
        return `[${tag} @ ${e.timestamp}]\n${e.content}`;
      })
      .join("\n\n");
  }

  async reset() {
    const next = this.writeLock.then(
      () =>
        new Promise<void>((resolve, reject) => {
          fs.truncate(this.filePath, 0, (err) => {
            if (err) return reject(err);
            this.entries = [];
            this.fileOffset = 0;
            resolve();
          });
        }),
    );
    this.writeLock = next.catch(() => {});
    await next;
    this.emit("reset");
  }

  close() {
    this.watcher?.close();
  }
}
