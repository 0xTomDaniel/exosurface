// Surface auto-name (#82; spec pages-and-activity N7, N5): a new surface is "New surface" until the person's first message is sent; then, beside
// Exo's turn, a small, fast model names it once from the person's first message and Exo's reply when it has arrived. The naming model is
// "namer" in the Exosurface local config (EXO_CONFIG exosurface.json, local-config.ts), with compactor's {provider, model,
// thinking} shape and validation; absent, it is models.namer in config/defaults.toml. One namer, set once in Exosurface's
// own config and shared by every profile (spec N7), never in an OptChat profile config. The file is read at each naming, so a change applies to the next surface named. It is called through Pi (the
// same CLI and JSONL RPC client the runtime uses, pi-rpc.ts) with no tools, extensions, context files or session, and must
// run on exactly that model and thinking: anything else is a failure, never a substitute.
import { z } from 'zod';
import { createReadStream, existsSync, readFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { join, basename } from 'node:path';
import { createInterface } from 'node:readline';
import { modelChoice, type ModelChoice } from '../../../src/config.ts';
import { childEnv } from '../../../src/env.ts';
import { isRecord } from '../../../src/store.ts';
import { shippedNamer } from './main-settings.ts';
import { PiRpc } from './pi-rpc.ts';
import { SOURCE } from './state.ts';

export const NEW_SURFACE = 'New surface';
/** The durable record on the BB thread (plugin metadata key): one per surface. Any record, Exo's or the person's rename
 * (#83), means Exo never names that surface again. */
export const NAME_RECORD = 'surfaceName';
export type NameRecord = { by: 'exo'; state: 'named'; name: string; model: string; thinking: string; at: string; usage?: { input: number; output: number } }
  | { by: 'exo'; state: 'failed'; reason: string; model?: string; thinking?: string; at: string }
  | { by: 'person'; state: 'named'; name: string; at: string };

/** The longest name the person may give a surface. */
const MAX_NAME = 80;
/** The person's name for a surface: trimmed, inner whitespace one space; empty or longer than MAX_NAME throws. */
export function personName(name: string) {
  const clean = name.trim().replace(/\s+/g, ' ');
  if (!clean) throw new Error('A surface name cannot be empty');
  if (clean.length > MAX_NAME) throw new Error(`A surface name is at most ${String(MAX_NAME)} characters`);
  return clean;
}

/** The naming model from the Exosurface local config file: its "namer", or the shipped one (config/defaults.toml) when absent. An invalid one throws. */
export function namerChoice(configFile: string): { choice: ModelChoice; from: 'config' | 'default' } {
  const config = existsSync(configFile) ? z.object({ namer: z.unknown().optional() }).parse(JSON.parse(readFileSync(configFile, 'utf8')) as unknown) : { namer: undefined };
  if (config.namer === undefined) return { choice: shippedNamer(SOURCE), from: 'default' };
  if (!modelChoice(config.namer)) throw new Error(`Invalid "namer" in ${configFile}: needs {"provider","model","thinking"} like "compactor"`);
  const { provider, model, thinking } = config.namer;
  return { choice: { provider, model, thinking }, from: 'config' };
}

/** A Pi or BB message part read for its words: only {type: "text", text: string} counts. */
const textPart = z.object({ type: z.literal('text'), text: z.string() });
const texts = (parts: unknown) => (Array.isArray(parts) ? parts : []).flatMap((p: unknown) => { const part = textPart.safeParse(p); return part.success ? [part.data.text] : []; });
/** A Pi message as read here: its role and content, either may be missing or malformed. */
const piMessage = z.object({ role: z.unknown().optional(), content: z.unknown().optional() });
type PiMessage = z.infer<typeof piMessage>;
const said = (message: PiMessage | undefined) => typeof message?.content === 'string' ? message.content : texts(message?.content).join('');

const personsTurn = z.object({ initiator: z.literal('user'), input: z.unknown().optional() });
/** Only the person's messages name a surface (owner ruling 2026-11-05): an agent's or the system's never does, nor uses up the
 * once-only naming. BB records each admitted message as a client/turn/requested thread event with its author ("initiator",
 * set by BB's resolveDispatchAuthor: "user" unless it came from another thread, "agent", or is a retry or notice, "system").
 * The person's first message: the text of the first such event whose initiator is "user", other than `skip` (New
 * surface's own control prompt); undefined when the person has sent nothing yet. */
export function personsFirst(rows: readonly { type: string; data?: unknown }[], skip: string): string | undefined {
  for (const row of rows) {
    const data = row.type === 'client/turn/requested' ? personsTurn.safeParse(row.data).data : undefined;
    if (!data) continue;
    const text = texts(data.input).join('\n');
    if (text.trim() && text.trim() !== skip) return text;
  }
  return undefined;
}

/** BB's largest page of thread events (BB 0.48 THREAD_EVENT_LIST_PAGE_SIZE: a larger limit is refused with HTTP 400). */
export const EVENT_PAGE = 100;
/** The person's first message (personsFirst) in a thread's whole client/turn/requested log, read oldest first a page of at
 * most EVENT_PAGE rows at a time, each page after the last row's seq, until it is found or a short page ends the log. */
export async function personsFirstInLog(page: (afterSeq: string | undefined) => Promise<readonly { type: string; seq: number; data?: unknown }[]>, skip: string): Promise<string | undefined> {
  for (let after: string | undefined; ;) {
    const rows = await page(after);
    const found = personsFirst(rows, skip);
    if (found !== undefined || rows.length < EVENT_PAGE) return found;
    const last = rows.at(-1);
    if (!last) return undefined;
    after = String(last.seq);
  }
}

/** Exo's words after `message` in a Pi session journal: the replies after the first person's entry holding that text, up to
 * the next person's entry; empty when the journal holds no such entry or no reply yet. Reads forward. */
export async function replyTo(sessionFile: string | undefined, message: string): Promise<string> {
  if (!sessionFile || !existsSync(sessionFile)) return '';
  const lines = createInterface({ input: createReadStream(sessionFile, 'utf8'), crlfDelay: Infinity });
  let found = false; const reply: string[] = [];
  try {
    for await (const line of lines) {
      let entry: unknown; try { entry = JSON.parse(line); } catch { continue; } // a line still being written
      if (!isRecord(entry) || entry['type'] !== 'message') continue;
      const msg = piMessage.safeParse(entry['message']).data;
      if (msg?.role === 'user') { if (found) break; found = said(msg).trim() === message.trim(); }
      else if (msg?.role === 'assistant' && found) reply.push(said(msg));
    }
  } finally { lines.close(); }
  return reply.filter(Boolean).join('\n\n');
}

const SYSTEM = 'You name a conversation for a sidebar. Answer with only the name: 2 to 5 words, no quotes, no trailing punctuation.';
const cut = (text: string, max: number) => text.length > max ? `${text.slice(0, max)}…` : text;
export const namePrompt = (message: string, reply: string) =>
  `The person's first message:\n${cut(message.trim(), 1500)}\n${reply.trim() ? `\nThe reply:\n${cut(reply.trim(), 1500)}\n` : ''}\nName this conversation in 2 to 5 words.`;

/** The model's answer as a sidebar name: its first line, unquoted, at most 5 words and 60 characters. Empty throws. */
function cleanName(answer: string) {
  const line = (answer.trim().split('\n')[0] ?? '').trim().replace(/^["'“‘`*#\s]+|["'”’`*.!?\s]+$/g, '').replace(/\s+/g, ' ');
  const name = line.split(' ').slice(0, 5).join(' ').slice(0, 60).trim();
  if (!name) throw new Error('The naming model gave no name');
  return name;
}

/** The namer's own Pi agent folder (#147): a fresh one under Exo's state dir for each naming, removed after it. A Pi that exits
 * between creating a lock in its agent folder and registering it leaves the lock for its 30 s stale time; in its own folder
 * that never holds up a surface's Pi on the primary agent folder. Its models.json and auth.json are symlinks to the primary
 * agent folder's, each only when that file exists: every credential form works as it does there, nothing is copied. Pi 1.1
 * never writes models.json and writes auth.json only for an OAuth refresh (refreshableCredential keeps those namers out of
 * this folder). Pi derives models-store.json from the unresolved models.json path and locks "<path>.lock" without
 * resolving links (proper-lockfile realpath: false), so models-store.json and every lock stay in this folder. */
function namerAgentDir(stateDir: string, primaryAgentDir: string) {
  mkdirSync(join(stateDir, 'namer'), { recursive: true, mode: 0o700 });
  const dir = mkdtempSync(join(stateDir, 'namer', 'pi-'));
  try {
    for (const file of ['models.json', 'auth.json']) if (existsSync(join(primaryAgentDir, file))) symlinkSync(join(primaryAgentDir, file), join(dir, file));
    return dir;
  } catch (error) { rmSync(dir, { recursive: true, force: true }); throw error; }
}

/** A Pi config file of the primary agent folder parsed as Pi 1.1 reads it: BOM stripped, and for models.json its `//` comments and
 * trailing commas (Pi's utils/json.js stripJsonComments, core/model-config.js ModelConfig.load). A file that is not valid JSON
 * throws an error naming only the file, never the parser's message: a JSON SyntaxError quotes the text, which may hold a
 * credential, and a naming failure is logged and kept in the thread's metadata. */
function piConfig(file: string, comments: boolean): unknown {
  const text = readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  try {
    const parsed: unknown = JSON.parse(comments ? text.replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*/g, m => (m.startsWith('"') ? m : '')).replace(/"(?:\\.|[^"\\])*"|,(\s*[}\]])/g, (m: string, tail: string | undefined) => tail ?? (m.startsWith('"') ? m : '')) : text);
    return parsed;
  } catch { throw new Error(`${basename(file)} in the primary Pi agent folder is not valid JSON`); }
}

/** Whether Pi could rewrite the provider's entry in the primary agent folder's auth.json: Pi refreshes, and so writes, only an
 * "oauth" entry (pi-ai auth/resolve.js resolveCredential, models.js resolveRefreshCredential); an "api_key" entry or none it
 * only reads. Anything else counts as refreshable; a file that is not valid JSON throws (piConfig). Reads only the entry's type. */
function refreshableCredential(primaryAgentDir: string, provider: string) {
  const file = join(primaryAgentDir, 'auth.json');
  if (!existsSync(file)) return false;
  const auth = piConfig(file, false), entry = isRecord(auth) ? auth[provider] : undefined;
  return entry !== undefined && !(isRecord(entry) && entry['type'] === 'api_key');
}

/** Pi RPC events, as the namer reads them: an assistant message_end is its answer, agent_end ends the call. */
const piEvent = z.object({ type: z.unknown().optional(), message: z.unknown().optional() });
const piReply = piMessage.extend({ role: z.literal('assistant'), stopReason: z.unknown().optional(), errorMessage: z.unknown().optional(), usage: z.unknown().optional() });
type Reply = z.infer<typeof piReply>;
interface Usage { input: number; output: number }
const tokenCounts = z.object({ input: z.unknown().optional(), output: z.unknown().optional() });
const count = (v: unknown) => typeof v === 'number' ? v : 0;
const tokens = (usage: unknown): Usage => { const used = tokenCounts.safeParse(usage).data; return { input: count(used?.input), output: count(used?.output) }; };
/** Pi's get_state reply as read here: the model it would run and its thinking. */
const piState = z.object({ model: z.unknown().optional(), thinkingLevel: z.unknown().optional() });
const piModel = z.object({ provider: z.unknown().optional(), id: z.unknown().optional() });

/** One namer call through Pi's RPC mode, in the namer's own agent folder (namerAgentDir; `agentDir`, the primary agent folder
 * it links to). When the provider's credential is refreshable (refreshableCredential), it runs in the
 * primary agent folder itself, as before #147, so a token refresh writes auth.json under that folder's own lock; `primary`
 * is told so. Rejects unless Pi runs the configured model and thinking, or on any model error. */
export async function callNamer(choice: ModelChoice, prompt: string, at: { piCli: string; agentDir: string; stateDir: string; cwd: string; primary?: () => void }, timeoutMs = 60_000) {
  const args = ['--no-session', '--no-tools', '--no-extensions', '--no-skills', '--no-prompt-templates', '--no-context-files', '--no-mcp', '--no-themes', '--no-approve',
    '--system-prompt', SYSTEM, '--provider', choice.provider, '--model', choice.model, '--thinking', choice.thinking];
  let finish: (v: { text: string; usage: Usage | undefined } | Error) => void = () => {};
  const done = new Promise<{ text: string; usage: Usage | undefined } | Error>(r => { finish = r; });
  let last: Reply | undefined;
  // Pi would report a models.json it cannot parse with the parser's message; checked here first, content-free (piConfig).
  if (existsSync(join(at.agentDir, 'models.json'))) piConfig(join(at.agentDir, 'models.json'), true);
  const shared = refreshableCredential(at.agentDir, choice.provider);
  if (shared) at.primary?.();
  let agentDir: string | undefined, rpc: PiRpc | undefined, timer: NodeJS.Timeout | undefined;
  try {
    agentDir = shared ? at.agentDir : namerAgentDir(at.stateDir, at.agentDir);
    rpc = new PiRpc(at.piCli, args, at.cwd, childEnv({ PI_CODING_AGENT_DIR: agentDir, PI_TELEMETRY: '0' }), (e: unknown) => {
      const event = piEvent.safeParse(e).data;
      const reply = event?.type === 'message_end' ? piReply.safeParse(event.message).data : undefined;
      if (reply) last = reply;
      if (event?.type === 'agent_end') {
        if (!last) finish(new Error('The naming model gave no answer'));
        else if (last.stopReason === 'error' || last.stopReason === 'aborted') { const why: unknown = last.errorMessage ?? last.stopReason; finish(new Error(`The naming model failed: ${String(why).slice(0, 300)}`)); }
        else finish({ text: said(last), usage: last.usage ? tokens(last.usage) : undefined });
      }
    }, error => { finish(error); });
    timer = setTimeout(() => { finish(new Error('The naming model timed out')); }, timeoutMs);
    const state = piState.safeParse(await rpc.send('get_state')).data, model = piModel.safeParse(state?.model).data;
    if (model?.provider !== choice.provider || model.id !== choice.model || state?.thinkingLevel !== choice.thinking)
      throw new Error(`Pi would run ${String(model?.provider)}/${String(model?.id)} thinking ${String(state?.thinkingLevel)}, not the configured ${choice.provider}/${choice.model} thinking ${choice.thinking}`);
    await rpc.send('prompt', { message: prompt });
    const answer = await done;
    if (answer instanceof Error) throw answer;
    return { name: cleanName(answer.text), usage: answer.usage };
  } finally { clearTimeout(timer); await rpc?.close(); if (!shared && agentDir) rmSync(agentDir, { recursive: true, force: true }); }
}
