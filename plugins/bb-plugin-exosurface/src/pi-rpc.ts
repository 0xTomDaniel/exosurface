import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { once } from 'node:events';
import { isRecord } from './store.ts';

/** One Pi RPC JSONL record other than a command response: a JSON object, otherwise untyped. */
export type PiEvent = Readonly<Record<string, unknown>>;
const asError = (error: unknown) => (error instanceof Error ? error : new Error(String(error)));

/** Pi 1.1 public JSONL protocol. No private Pi or BB imports. */
export class PiRpc {
private event: (event: PiEvent) => void;
private lost: (error: Error) => void;

  private child: ChildProcessWithoutNullStreams;
  private pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
  private next = 0;
  private failure?: Error;
  private writes = Promise.resolve();
  private exit: Promise<void>;
  constructor(cli: string, args: string[], cwd: string, env: NodeJS.ProcessEnv,
     event: (event: PiEvent) => void,  lost: (error: Error) => void) {
this.event = event;
this.lost = lost;

    this.child = spawn(process.execPath, [cli, '--mode', 'rpc', ...args], { cwd, env, stdio: 'pipe' });
    // Pi emits whole tool results and turn snapshots, including base64 images.
    // Bound each JSONL record, not the combined contents of a stdout chunk.
    const MAX_FRAME_LENGTH = 64 * 1024 * 1024;
    const refuseOversize = () => { this.fail(new Error('Pi RPC frame exceeded 64 MiB character limit')); this.child.kill(); };
    let buffer = '';
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', (chunk: string) => {
      buffer += chunk;
      let at: number;
      while ((at = buffer.indexOf('\n')) >= 0) {
        if (at > MAX_FRAME_LENGTH) { refuseOversize(); return; }
        const line = buffer.slice(0, at).replace(/\r$/, ''); buffer = buffer.slice(at + 1);
        try {
          const message: unknown = JSON.parse(line);
          if (!isRecord(message)) throw new Error('Pi RPC record is not an object');
          if (message['type'] === 'response') {
            const id = message['id'], error = message['error'];
            const request = typeof id === 'string' ? this.pending.get(id) : undefined;
            if (typeof id === 'string' && request) {
              clearTimeout(request.timer); this.pending.delete(id);
              if (message['success']) request.resolve(message['data']);
              else request.reject(new Error(typeof error === 'string' && error ? error : 'Pi command rejected'));
            }
          } else this.event(message);
        } catch { this.fail(new Error('Invalid Pi RPC record or event translation')); this.child.kill(); return; }
      }
      if (buffer.length > MAX_FRAME_LENGTH) refuseOversize();
    });
    // Drain diagnostics without retaining or printing provider output/credentials.
    this.child.stderr.resume();
    this.child.on('error', e => { this.fail(e); });
    this.exit = new Promise(resolve => this.child.once('close', (code, signal) => {
      this.fail(new Error(`Pi exited (${String(code)}, ${String(signal)})`)); resolve();
    }));
  }
  get pid() { return this.child.pid; }
  private fail(error: Error) {
    if (this.failure) return;
    this.failure = error;
    for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(error); }
    this.pending.clear(); this.lost(error);
  }
  async send(type: string, fields: Record<string, unknown> = {}, timeoutMs = 30_000): Promise<unknown> {
    if (this.failure) throw this.failure;
    const id = `exo-${String(++this.next)}`;
    const response = new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`Pi ${type} timed out`)); }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
    });
    this.writes = this.writes.then(async () => {
      if (!this.child.stdin.write(JSON.stringify({ id, type, ...fields }) + '\n')) await once(this.child.stdin, 'drain');
    });
    void this.writes.catch((error: unknown) => { this.fail(asError(error)); });
    return response;
  }
  notify(type: string, fields: Record<string, unknown>) {
    if (this.failure) throw this.failure;
    this.writes = this.writes.then(async () => {
      if (!this.child.stdin.write(JSON.stringify({ type, ...fields }) + '\n')) await once(this.child.stdin, 'drain');
    });
    void this.writes.catch((error: unknown) => { this.fail(asError(error)); });
  }
  async close() {
    if (this.failure) return this.exit;
    this.child.stdin.end();
    const timer = setTimeout(() => this.child.kill('SIGTERM'), 8_000);
    const hard = setTimeout(() => this.child.kill('SIGKILL'), 12_000);
    try { await this.exit; } finally { clearTimeout(timer); clearTimeout(hard); }
  }
}
