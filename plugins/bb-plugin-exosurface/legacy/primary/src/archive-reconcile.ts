// Archive reconciliation (#360, spec conversation-memory K2, K3; ADR 0005): a surface's own Pi session is the original record.
// Before OptChat opens a profile's memory (native-optchat.ts, its first session_start handler, while the profile lock is
// free), every original contribution the session holds and the archive lacks is appended through OptChat's own archive
// (Memory.append, the call its import uses), each with a stable `import:` receipt and its source identity: surface,
// conversation, entry and page version. Nothing is rewritten and no second index is kept: search, zoom and date stay
// OptChat's. Repeating it adds nothing.
//
// What the archive already holds is matched as OptChat's live logger wrote it (transcript.ts logMessage): same kind, text
// and original time, one archive entry per original, so identical words at the same time stay distinct contributions. A
// result the live logger shortened (cap) is appended again in full: the archive held only its head and tail. A break in the
// session (an entry whose parent is absent) is recorded as a missing original, with Pi's summary marked as not a quotation.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';

// The OptChat 0.15.3 interface used here (memory.ts, transcript.ts, core/messages.ts, import/job.ts, profiles.ts), loaded
// from the configured source at run time, as Pi loads OptChat itself, and checked as it loads: a source without it refuses.
type Kind = 'user' | 'talk' | 'tool' | 'echo' | 'note' | 'work';
interface Origin { source: 'pi'; conversation: string; message: string; title: string; project?: string }
// An archive entry as the memory keeps it in RAM: its metadata; its text is read through text(i).
interface ArchiveEntry { i: number; kind: Kind; date: string; receipt?: string }
interface Archive { readonly root: readonly ArchiveEntry[]; text(i: number): string; append(kind: Kind, text: string, date: string, receipt: string, origin: Origin): unknown; close(): Promise<void> }
type OpenArchive = (directory: string, compress: () => Promise<string>, options?: { warn?: (s: string) => void }) => Promise<Archive>;
interface OptChat {
  memory: { Memory: { open: OpenArchive } };
  transcript: { logMessage(memory: { append(kind: Kind, text: string, date: string): unknown }, message: unknown): void; textContent(content: unknown, images?: boolean): string };
  messages: { boundedMessage<M>(message: M): M };
  job: { pendingImport(dir: string): unknown };
  profiles: { memoryDirectory(dir: string): string; lockProfile(dir: string, description: string): Promise<() => Promise<void>> };
}
async function optchat(source: string): Promise<OptChat> {
  const load = async (file: string): Promise<unknown> => import(pathToFileURL(join(source, 'src', file)).href);
  const [memory, transcript, messages, job, profiles] = await Promise.all(['memory.ts', 'transcript.ts', 'core/messages.ts', 'import/job.ts', 'profiles.ts'].map(load));
  const at = (v: unknown, path: string) => path.split('.').reduce<unknown>((o, k) => (typeof o === 'object' || typeof o === 'function') && o !== null ? (o as Record<string, unknown>)[k] : undefined, v);
  const needed: [unknown, string, string][] = [[memory, 'memory.ts', 'Memory.open'], [memory, 'memory.ts', 'Memory.prototype.text'], [transcript, 'transcript.ts', 'logMessage'],
    [transcript, 'transcript.ts', 'textContent'], [messages, 'core/messages.ts', 'boundedMessage'], [job, 'import/job.ts', 'pendingImport'], [profiles, 'profiles.ts', 'memoryDirectory'], [profiles, 'profiles.ts', 'lockProfile']];
  const lacking = needed.flatMap(([m, file, path]) => typeof at(m, path) === 'function' ? [] : [`${file} ${path}`]);
  if (lacking.length) throw new Error(`OptChat at ${source} lacks the archive interface Exo uses (0.15.3): ${lacking.join(', ')}`);
  return { memory, transcript, messages, job, profiles } as OptChat;
}

// Pi 1.10 session records (session-manager.d.ts, messages.d.ts, pi-ai types.d.ts): the header and every entry type and
// message role, each validated strictly; a record of any other form refuses the whole reconciliation. Only user,
// assistant and tool result messages are contributions; the others are read for their place in the conversation.
const text = z.strictObject({ type: z.literal('text'), text: z.string(), textSignature: z.string().optional() });
const image = z.strictObject({ type: z.literal('image'), data: z.string(), mimeType: z.string() });
const thinking = z.strictObject({ type: z.literal('thinking'), thinking: z.string(), thinkingSignature: z.string().optional(), redacted: z.boolean().optional() });
// Open JSON only where Pi types it open (JsonValue, JsonObject, a tool's parameters); every other record strict.
const json = z.json(), jsonObject = z.record(z.string(), z.json());
const cost = z.strictObject({ input: z.number(), output: z.number(), cacheRead: z.number(), cacheWrite: z.number(), total: z.number(), totalFromProvider: z.boolean().optional() });
const usage = z.strictObject({ input: z.number(), output: z.number(), cacheRead: z.number(), cacheWrite: z.number(), cacheWrite1h: z.number().optional(), reasoning: z.number().optional(), imageOutput: z.number().optional(), totalTokens: z.number(), cost });
const constrainedSampling = z.union([z.literal(false), z.strictObject({ type: z.literal('json_schema'), strict: z.enum(['prefer', 'require']) }),
  z.strictObject({ type: z.literal('grammar'), variants: z.strictObject({ openai_lark: z.string().optional(), openai_regex: z.string().optional() }) })]);
const tool = z.strictObject({ name: z.string(), description: z.string(), parameters: jsonObject, constrainedSampling: constrainedSampling.optional() });
const diagnostic = z.strictObject({ type: z.string(), timestamp: z.number(), error: z.strictObject({ name: z.string().optional(), message: z.string(), stack: z.string().optional(), code: z.union([z.string(), z.number()]).optional() }).optional(), details: jsonObject.optional() });
const deferred = z.strictObject({ provider: z.string(), modelId: z.string(), api: z.string(), id: z.string(), expiresAt: z.number().optional(), pollAfterMs: z.number().optional(), data: json.optional() });
const nestedCalls = z.strictObject({ calls: z.array(z.strictObject({ id: z.string(), name: z.string(), arguments: jsonObject.optional(), argumentsBytes: z.number().optional(),
  status: z.enum(['ok', 'error', 'unfinished']), durationMs: z.number().optional(), error: z.string().optional() })), complete: z.boolean() });
const toolCall = z.strictObject({ type: z.literal('toolCall'), id: z.string(), name: z.string(), arguments: jsonObject, thoughtSignature: z.string().optional(), namespace: z.string().optional(), argumentsError: z.string().optional() });
const content = z.union([z.string(), z.array(z.union([text, image]))]);
const user = z.strictObject({ role: z.literal('user'), content, timestamp: z.number() });
const assistant = z.strictObject({ role: z.literal('assistant'), content: z.array(z.union([text, thinking, toolCall])), api: z.string(), provider: z.string(), model: z.string(),
  responseModel: z.string().optional(), responseId: z.string().optional(), providerThinkingLevel: z.string().optional(), thinkingLevel: z.string().optional(), diagnostics: z.array(diagnostic).optional(),
  usage, stopReason: z.string(), deferred: deferred.optional(), errorMessage: z.string().optional(), rawStopReason: z.string().optional(), endTurn: z.boolean().optional(), timestamp: z.number(), durationMs: z.number().optional() });
const toolResult = z.strictObject({ role: z.literal('toolResult'), toolCallId: z.string(), toolName: z.string(), content: z.array(z.union([text, image])), details: json.optional(),
  usage: usage.optional(), nestedCalls: nestedCalls.optional(), isError: z.boolean(), timestamp: z.number(), durationMs: z.number().optional() });
const system = z.strictObject({ role: z.literal('system'), content: z.union([z.string(), z.array(text)]), sections: z.record(z.string(), z.string().nullable()).optional(), toolsAdded: z.array(tool).optional(), toolsRemoved: z.array(z.strictObject({ name: z.string() })).optional(), timestamp: z.number() });
const message = z.discriminatedUnion('role', [user, assistant, toolResult, system,
  z.strictObject({ role: z.literal('bashExecution'), command: z.string(), output: z.string(), exitCode: z.number().optional(), cancelled: z.boolean(), truncated: z.boolean(), fullOutputPath: z.string().optional(), fullOutputError: z.string().optional(), timestamp: z.number(), excludeFromContext: z.boolean().optional() }),
  z.strictObject({ role: z.literal('custom'), customType: z.string(), content, display: z.boolean(), details: json.optional(), timestamp: z.number() }),
  z.strictObject({ role: z.literal('branchSummary'), summary: z.string(), fromId: z.string().nullable(), timestamp: z.number() }),
  z.strictObject({ role: z.literal('compactionSummary'), summary: z.string(), tokensBefore: z.number(), timestamp: z.number() })]);
const header = z.strictObject({ type: z.literal('session'), version: z.number().optional(), id: z.string(), timestamp: z.string(), cwd: z.string(), parentSession: z.string().optional() });
const base = { id: z.string(), parentId: z.string().nullable(), timestamp: z.string() };
const entry = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('message'), ...base, message }),
  z.strictObject({ type: z.literal('thinking_level_change'), ...base, thinkingLevel: z.string() }),
  z.strictObject({ type: z.literal('model_change'), ...base, provider: z.string(), modelId: z.string() }),
  z.strictObject({ type: z.literal('usage'), ...base, kind: z.string(), provider: z.string(), model: z.string(), usage, note: z.string().optional() }),
  z.strictObject({ type: z.literal('compaction'), ...base, summary: z.string(), firstKeptEntryId: z.string(), tokensBefore: z.number(), details: json.optional(), usage: usage.optional(), fromHook: z.boolean().optional(), systemMessage: system.optional() }),
  z.strictObject({ type: z.literal('branch_summary'), ...base, fromId: z.string(), summary: z.string(), details: json.optional(), usage: usage.optional(), fromHook: z.boolean().optional() }),
  z.strictObject({ type: z.literal('custom'), ...base, customType: z.string(), data: json.optional() }),
  z.strictObject({ type: z.literal('custom_message'), ...base, customType: z.string(), content, details: json.optional(), display: z.boolean() }),
  z.strictObject({ type: z.literal('context_edit'), ...base, targetId: z.string(), replacement: z.strictObject({ content: z.union([content, z.array(z.union([text, thinking, toolCall, image]))]) }).nullable() }),
  z.strictObject({ type: z.literal('label'), ...base, targetId: z.string(), label: z.string().optional() }),
  z.strictObject({ type: z.literal('session_info'), ...base, name: z.string().optional() })]);
// The page tool's result details (legacy/surface/src/workspace-extension.ts): the page versions a call committed.
const pageDetails = z.strictObject({ delta: json.optional(), revision: z.number(), retired: json.optional(), stage: json.optional(), cards: z.array(z.strictObject({ surface: z.string(), action: z.string(), revision: z.number() })) });

interface Original { kind: Kind; text: string; full: string; date: string; entry: string; pages: string }
export interface Reconciled { added: number; shortened: number; missing: number; already: number }

const digest = (s: string) => createHash('sha256').update(s).digest('hex');

/** A Pi 1.10 session file, every record validated strictly: its header, then its entries in file order. */
export function readSession(sessionFile: string) {
  const [first, ...rest] = readFileSync(sessionFile, 'utf8').split('\n').filter(l => l.trim()).map(l => JSON.parse(l) as unknown);
  return { session: header.parse(first), entries: rest.map(r => entry.parse(r)) };
}

/** The session's originals, in file order, each as OptChat's live logger would have archived it and in full; with
 *  `through`, only those up to that entry (none when it is absent). */
function originals(o: OptChat, sessionFile: string, through?: string) {
  const { session, entries: all } = readSession(sessionFile);
  const entries = through === undefined ? all : all.slice(0, all.findIndex(e => e.id === through) + 1);
  const ids = new Set(entries.map(e => e.id));
  const messages = entries.flatMap(e => e.type === 'message' ? [e.message] : []);
  // The page versions each page call committed, by call id.
  const committed = new Map<string, string>();
  for (const m of messages) if (m.role === 'toolResult') { const d = pageDetails.safeParse(m.details); if (d.success && d.data.cards.length) committed.set(m.toolCallId, d.data.cards.map(c => `${c.surface}@${String(c.revision)}`).join(', ')); }
  const found: Original[] = [], gaps: { absent: string; entry: string; summary?: string }[] = [];
  entries.forEach((e, i) => {
    // One gap per absent parent, however many entries name it.
    if (e.parentId !== null && !ids.has(e.parentId) && !gaps.some(g => g.absent === e.parentId)) {
      const summary = entries.slice(i).flatMap(c => c.type === 'compaction' ? [c.summary] : [])[0];
      gaps.push({ absent: e.parentId, entry: e.id, ...(summary === undefined ? {} : { summary }) });
    }
    if (e.type !== 'message') return;
    const m = e.message;
    const logged: { kind: Kind; text: string; date: string }[] = [];
    // As OptChat's live logger archives it: the message as its message_end bounds it (boundedMessage), then logged (#361).
    o.transcript.logMessage({ append: (kind, t, date) => { logged.push({ kind, text: t, date }); } }, o.messages.boundedMessage(m));
    const calls = m.role === 'assistant' ? m.content.filter(b => b.type === 'toolCall') : [];
    let call = 0;
    logged.forEach((l, k) => {
      const pages = l.kind === 'tool' ? committed.get(calls[call++]?.id ?? '') : m.role === 'toolResult' ? committed.get(m.toolCallId) : undefined;
      const full = m.role === 'toolResult' && l.kind === 'echo' ? `${m.toolName}: ${o.transcript.textContent(m.content, m.toolName !== 'zoom')}` : l.text;
      found.push({ ...l, full, entry: logged.length > 1 ? `${e.id}#${String(k)}` : e.id, pages: pages ?? '' });
    });
  });
  return { session: session.id, found, gaps };
}

/** Appends the session's originals the archive lacks. Call while no Pi holds the profile (it takes OptChat's profile lock). */
export async function reconcileArchive(input: { optchat: string; profileDir: string; sessionFile: string; surface: string }): Promise<Reconciled> {
  const o = await optchat(input.optchat);
  if (o.job.pendingImport(input.profileDir)) throw new Error('An OptChat import is pending on this profile; originals not reconciled');
  const unlock = await o.profiles.lockProfile(input.profileDir, `${input.surface} · archive reconciliation · PID ${String(process.pid)}`);
  try {
    const memory = await o.memory.Memory.open(o.profiles.memoryDirectory(input.profileDir), () => Promise.reject(new Error('Summaries are built by OptChat in Pi')), { warn: () => { /* OptChat builds what is owed once Pi opens it */ } });
    try { return appendOriginals(o, memory, input.sessionFile, input.surface); } finally { await memory.close(); }
  } finally { await unlock(); }
}

/** The archives OptChat opens in this process (its Memory.open, watched from here on), by directory: in Pi, OptChat's own
 *  memory of the profile it holds. Load before OptChat opens one (#361). */
export async function watchArchives(source: string) {
  const o = await optchat(source), opened = new Map<string, Archive>(), memory = o.memory.Memory, open = memory.open.bind(memory);
  memory.open = async (directory, ...rest) => { const archive = await open(directory, ...rest); opened.set(directory, archive); return archive; };
  /** Appends the session's originals the profile's open archive lacks, through that archive: the one OptChat holds
   *  under its profile lock. Nothing happens when OptChat holds no archive of that profile. */
  // `through`: only the session's entries up to that one, the ones OptChat has logged already.
  return (input: { profileDir: string; sessionFile: string; surface: string; through?: string }): Reconciled | undefined => {
    const archive = opened.get(o.profiles.memoryDirectory(input.profileDir));
    return archive && appendOriginals(o, archive, input.sessionFile, input.surface, input.through);
  };
}

/** Appends what `memory` lacks of the session's originals (above), each with its receipt and source identity. */
function appendOriginals(o: OptChat, memory: Archive, sessionFile: string, surface: string, through?: string): Reconciled {
  const { session, found, gaps } = originals(o, sessionFile, through);
  const receipts = new Set(memory.root.map(e => e.receipt).filter(Boolean));
  // What the live logger archived, one per original: [kind, text, date] -> count.
  const live = new Map<string, number>();
  for (const e of memory.root) if (!e.receipt?.startsWith('import:')) { const k = JSON.stringify([e.kind, memory.text(e.i), e.date]); live.set(k, (live.get(k) ?? 0) + 1); }
  const result: Reconciled = { added: 0, shortened: 0, missing: 0, already: 0 };
  const origin = (message: string): Origin => ({ source: 'pi', conversation: session, message, title: surface, project: surface });
  for (const c of found) {
    const receipt = `import:${digest(JSON.stringify(['exosurface', surface, session, c.entry, c.kind]))}`;
    if (receipts.has(receipt)) { result.already++; continue; }
    const k = JSON.stringify([c.kind, c.text, c.date]), n = live.get(k) ?? 0;
    const shortened = n > 0 && c.full !== c.text;
    if (n > 0) { live.set(k, n - 1); if (!shortened) { result.already++; continue; } }
    const head = `[Original · surface ${surface} · conversation ${session} · entry ${c.entry}${c.pages ? ` · page ${c.pages}` : ''} · ${c.date}${shortened ? ' · in full; the archive held it shortened' : ''}]`;
    memory.append(c.kind, `${head}\n${c.full}`, c.date, receipt, origin(c.entry));
    receipts.add(receipt); result[shortened ? 'shortened' : 'added']++;
  }
  for (const g of gaps) {
    const receipt = `import:${digest(JSON.stringify(['exosurface', surface, session, 'missing', g.absent]))}`;
    if (receipts.has(receipt)) continue;
    const said = g.summary === undefined ? 'No summary of them remains.' : `Pi's summary of them, which is not a quotation of the original:\n${g.summary}`;
    const at = rest(found, g.entry);
    memory.append('note', `[Original missing · surface ${surface} · conversation ${session} · before entry ${g.entry}]\nThe original contributions before this entry are not in this surface's session: they cannot be quoted. ${said}`, at, receipt, origin(`missing:${g.absent}`));
    receipts.add(receipt); result.missing++;
  }
  return result;
}
/** The original time of the first contribution at or after an entry, for a gap's note; now when none follows. */
const rest = (found: readonly Original[], entry: string) => found.find(f => f.entry === entry || f.entry.startsWith(`${entry}#`))?.date ?? new Date().toISOString();
