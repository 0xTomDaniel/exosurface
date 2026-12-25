// Independent local Pi owner. BB connections are disposable views, not owners.
// One lane per thread: the primary canonical thread, plus each thread bound to its own profile (thread-profiles.ts, #67);
// every lane has its own Pi, session, view client and projection cursor (spec pages-and-activity S9).
import { createServer, createConnection, type Socket } from 'node:net';
import { existsSync, mkdirSync, chmodSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { replayJournalSuffix } from './journal.ts';
import { viewEvent } from './view-event.ts';
import { requireLocal } from './local-config.ts';
import { HOME, CANONICAL_HOME, CANONICAL_PROFILE, PI_CLI, VAULT, load, save, binding, bindingSchema, threadProfile, threadPagesHome } from './state.ts';
import { promptWithPrimaryModel } from './model-selection.ts';
import { PiRpc } from './pi-rpc.ts';
import { runtimeLaunch, assertNativeOwner } from './runtime.ts';
import { freshCanonicalReceipt, isRecord } from './canonical-fresh.ts';
import { updateFeedback } from './overview.ts';
import { OWNER_DIR, OWNER_SOCKET } from './owner-client.ts';
import { COMPACTING, headline, step } from './activity.ts';
import { FIRST_STEP } from './first-step.ts';
import { z } from 'zod';
import { sharedPages } from '../../surface/src/shared-pages.ts';
import { assertTurnCommand } from '../../surface/src/canvas-client.ts';
import { turnCommits, turnSchema } from '../../surface/src/persons-turn.ts';

// Pi 1.1 RPC responses the owner reads (get_state, get_commands, prompt) and runtime-info.json as the runtime's extension
// writes it (live.ts); the lane's projection cursor file as cursor() saves it.
const piStateSchema = z.object({ sessionFile: z.string(), isStreaming: z.boolean() });
const piCommandsSchema = z.object({ commands: z.array(z.object({ name: z.string(), source: z.string() })) });
const piPromptSchema = z.object({ disposition: z.string().optional() }).nullish();
const runtimeInfoSchema = z.object({ boundProfile: z.string() });
const cursorSchema = z.object({ offset: z.number() });
/** One Pi RPC event (pi-rpc.ts hands over each JSON record but a response): the fields the owner reads, each checked where
 * read; the rest pass to the view as they came. */
interface PiEvent { readonly type?: unknown; readonly assistantMessageEvent?: unknown; readonly toolName?: unknown; readonly args?: unknown; readonly method?: unknown; readonly id?: unknown; readonly [field: string]: unknown }
interface AssistantMessageEvent { readonly type?: unknown; readonly delta?: unknown; readonly content?: unknown }
const assistantEvent = (e: PiEvent): AssistantMessageEvent | undefined => e.type === 'message_update' && isRecord(e.assistantMessageEvent) ? e.assistantMessageEvent : undefined;
/** One view socket line (owner-client.ts, canvas-client.ts): a JSON object, its fields checked where read; a forwarded Pi
 * command keeps its other fields. */
interface OwnerLine { readonly id?: unknown; readonly type?: unknown; readonly threadId?: unknown; readonly checkpoint?: unknown; readonly request?: unknown; readonly [field: string]: unknown }
/** A page command's request (canvas-client.ts); none when it is not an object. */
interface PageRequest { readonly revision?: unknown; readonly label?: unknown; readonly line?: unknown; readonly page?: unknown }
const pageRequest = (line: OwnerLine): PageRequest => isRecord(line.request) ? line.request : {};
/** A view event the lane keeps for a reattaching view (attach replays the incomplete message's tail). */
interface TailRecord { readonly kind: 'event'; readonly event: PiEvent; readonly checkpoint?: number }
// An intent receipt is not an owner binding. Refuse incomplete setup before
// loading the canonical pointer; the normal existing-session route is unchanged.
if (existsSync(join(HOME, 'canonical-fresh.json'))) freshCanonicalReceipt(HOME, CANONICAL_HOME, CANONICAL_PROFILE);
const primary = z.object({ threadId: z.string() }).parse(load(join(HOME, 'canonical-thread.json'))).threadId;
const original = bindingSchema.optional().parse(binding(primary));
if (!original?.sessionFile || original.runtimeKind !== 'canonical') throw new Error('Existing canonical session required');
mkdirSync(OWNER_DIR, { recursive: true, mode: 0o700 });
interface Lane {
  threadId: string; profile: string; sessionFile: string; cursorFile: string; pi: PiRpc;
  ready: boolean; streaming: boolean; client?: Socket | undefined; attached: boolean; sequence: number;
  tail: TailRecord[]; tailBytes: number; checkpoints: Map<number, number>; acknowledged: number; startup: Promise<void>;
  /** What Exo is doing right now (activity.ts), while it works; the reasoning block it is read from. */
  activity?: string | undefined; thinking?: string | undefined;
  /** Whether Pi is compacting the lane's working context (its compaction_start until compaction_end), whatever triggered it. */
  compacting?: boolean | undefined;
}
/** The lane's line as the Exo block shows it (spec E9): Exo is compacting while Pi compacts, else what Exo is doing. */
const shown = (lane: Lane) => lane.compacting ? COMPACTING : lane.activity;
const lanes = new Map<string, Lane>();
/** The lane's pages, as its Pi's page extension left them: each bound thread's in its own pages folder (#68). */
const sharedOf = (lane: Lane) => sharedPages(lane.threadId === primary ? HOME : threadPagesHome(lane.threadId));
const pagesOf = (lane: Lane) => sharedOf(lane).read();
const size = (file: string) => existsSync(file) ? statSync(file).size : 0;
/** The lane's projection cursor: where its BB view has acknowledged the native journal up to. */
function cursor(lane: Pick<Lane, 'cursorFile' | 'sessionFile'>) {
  if (existsSync(lane.cursorFile)) return cursorSchema.parse(load(lane.cursorFile)).offset;
  const offset = size(lane.sessionFile); save(lane.cursorFile, { sessionFile: lane.sessionFile, offset }); return offset;
}
let shuttingDown = false;
const lanePrimary = () => lanes.get(primary);
const state = (error?: string) => {
  const p = lanePrimary();
  save(join(OWNER_DIR, 'state.json'), { version: 2, ready: p?.ready ?? false, streaming: p?.streaming ?? false, compacting: p?.compacting ?? false, activity: p ? shown(p) : undefined, ownerPid: process.pid, piPid: p?.pi?.pid,
    threadId: primary, profile: CANONICAL_PROFILE, sessionFile: original.sessionFile, clients: p?.attached ? 1 : 0,
    threads: Object.fromEntries([...lanes.values()].filter(l => l.threadId !== primary).map(l => [l.threadId, { profile: l.profile, ready: l.ready, streaming: l.streaming, compacting: l.compacting ?? false, activity: shown(l), piPid: l.pi?.pid, clients: l.attached ? 1 : 0 }])),
    updatedAt: new Date().toISOString(), ...(error ? { error } : {}) });
  // Each bound thread's own pages folder carries its lane's state, as the primary's HOME carries the primary's (#68).
  for (const l of lanes.values()) if (l.threadId !== primary) save(join(threadPagesHome(l.threadId), 'owner', 'state.json'), { version: 2, ready: l.ready, streaming: l.streaming, compacting: l.compacting ?? false, activity: shown(l), ownerPid: process.pid, piPid: l.pi?.pid,
    threadId: l.threadId, profile: l.profile, sessionFile: l.sessionFile, clients: l.attached ? 1 : 0, updatedAt: new Date().toISOString(), ...(error ? { error } : {}) });
};
const write = (socket: Socket, value: unknown) => {
  if (socket.destroyed) return;
  // A slow view must never backpressure the native owner indefinitely.
  if (socket.writableLength > 16 * 1024 * 1024) { socket.destroy(); return; }
  socket.write(JSON.stringify(value) + '\n');
};
function outgoing(lane: Lane, event: PiEvent, checkpoint?: number) {
  const value: TailRecord = { kind: 'event', event, ...(checkpoint ? { checkpoint } : {}) };
  const bytes = JSON.stringify(value).length;
  lane.tail.push(value); lane.tailBytes += bytes;
  while (lane.tail.length > 4000 || lane.tailBytes > 8 * 1024 * 1024) lane.tailBytes -= JSON.stringify(lane.tail.shift()).length;
  if (lane.attached && lane.client) write(lane.client, value);
}
/** Keeps the lane's line of what Exo is doing (spec pages-and-activity E9): the first step at a turn's start, then set by
 * reasoning and tool steps, cleared at its end; while Pi compacts, Exo is compacting instead. True when the line shown changed. */
function noteActivity(lane: Lane, e: PiEvent) {
  const before = shown(lane), m = assistantEvent(e);
  // A send-back of a words-only ending (spec E11) starts another agent run inside the same activity: the line goes on.
  if (e.type === 'agent_start') lane.activity ??= FIRST_STEP;
  else if (e.type === 'agent_settled') lane.activity = undefined;
  else if (e.type === 'compaction_start') lane.compacting = true;
  else if (e.type === 'compaction_end') lane.compacting = false;
  else if (e.type === 'tool_execution_start') {
    const toolName: unknown = e.toolName ?? ''; // Pi's name as it came, whatever JSON value it is
    lane.activity = step(String(toolName), e.args);
  }
  else if (m?.type === 'thinking_start') lane.thinking = '';
  else if (m?.type === 'thinking_delta' || m?.type === 'thinking_end') {
    lane.thinking = m.type === 'thinking_end' && typeof m.content === 'string' ? m.content : (lane.thinking ?? '') + (typeof m.delta === 'string' ? m.delta : '');
    lane.activity = headline(lane.thinking, m.type === 'thinking_end') ?? lane.activity;
  }
  return shown(lane) !== before;
}
function onEvent(lane: Lane, event: unknown) {
  // pi-rpc.ts refuses a null record; any other value that is no object has no type the view lists.
  if (!isRecord(event)) return;
  let e: PiEvent = event;
  // Read before the stream is thinned for BB; owner state carries the line on each change (turn start and end write it anyway).
  if (noteActivity(lane, e) && e.type !== 'agent_start' && e.type !== 'agent_settled') state();
  // Thinking/argument partial snapshots aren't needed by this presentation.
  if (e.type === 'message_update') {
    const m = assistantEvent(e);
    if (m?.type !== 'text_delta') return;
    e = { type: e.type, assistantMessageEvent: { type: 'text_delta', delta: m.delta } };
  }
  if (e.type === 'extension_ui_request') {
    const method = typeof e.method === 'string' ? e.method : '';
    if (['notify', 'setStatus'].includes(method)) updateFeedback(lane.threadId, e);
    else if (['select', 'confirm', 'input', 'editor'].includes(method)) lane.pi.notify('extension_ui_response', { id: e.id, cancelled: true });
    return; // Feedback is latest state, not thousands of BB event snapshots.
  }
  if (!['agent_start','agent_end','agent_settled','message_start','message_update','message_end','tool_execution_start','tool_execution_end','extension_error'].includes(typeof e.type === 'string' ? e.type : '')) return;
  if (e.type === 'agent_start') { lane.streaming = true; lane.tail = []; lane.tailBytes = 0; state(); }
  let checkpoint: number | undefined;
  if (e.type === 'agent_settled') {
    lane.streaming = false; checkpoint = ++lane.sequence;
    lane.checkpoints.set(checkpoint, size(lane.sessionFile)); state();
  }
  outgoing(lane, viewEvent(e), checkpoint);
}

// Read only the unprojected suffix of the authoritative native journal. No extra
// full-content journal, full-history RPC frame, or old-conversation replay.
function replayJournal(lane: Lane, socket: Socket, through: number) {
  return replayJournalSuffix(lane.sessionFile, lane.acknowledged, through, event => { write(socket, { kind: 'event', event: viewEvent(event) }); }).opened;
}

/** Starts a thread's own Pi on its own profile. Never takes over a profile another process holds. */
function launch(threadId: string, profile: string, sessionFile: string | undefined, cursorFile: string, lost: (lane: Lane) => void): Lane {
  const lane = { threadId, profile, sessionFile: sessionFile ?? '', cursorFile, ready: false, streaming: false, attached: false, sequence: 0, tail: [], tailBytes: 0, checkpoints: new Map() } as unknown as Lane;
  lanes.set(threadId, lane); state(); // A bound thread's page extensions refuse to load before its pages folder has owner state.
  // A known session's cursor is taken before Pi starts, as the primary always has; a new session's once Pi names it.
  if (sessionFile) lane.acknowledged = cursor(lane);
  lane.startup = (async () => {
    const nativeSocket = join(CANONICAL_HOME, 'profiles', profile, 'lock.sock');
    const busy = await new Promise<boolean>(resolve => {
      const socket = createConnection(nativeSocket); socket.setTimeout(1000);
      socket.once('connect', () => { socket.destroy(); resolve(true); });
      socket.once('error', () => resolve(false)); socket.once('timeout', () => { socket.destroy(); resolve(true); });
    });
    if (busy) throw new Error('An existing native owner must release normally before service startup');
    const run = runtimeLaunch(profile, threadId, sessionFile);
    requireLocal(PI_CLI, 'piCli'); requireLocal(VAULT, 'vault');
    lane.pi = new PiRpc(PI_CLI, run.args, VAULT, run.env, e => {
      try { onEvent(lane, e); } catch { state('View/feedback projection failed; Pi remains independent'); }
    }, () => { lane.ready = false; lost(lane); });
    const reply: unknown = await lane.pi.send('get_state'); await assertNativeOwner(profile, lane.pi.pid);
    const native = piStateSchema.parse(reply);
    if (sessionFile && native.sessionFile !== sessionFile) throw new Error('Native session mismatch');
    lane.sessionFile = native.sessionFile;
    const info = runtimeInfoSchema.parse(load(join(HOME,'runtime-info',`${threadId}.json`)));
    if (info.boundProfile !== profile) throw new Error('Native profile binding missing');
    if (!sessionFile) lane.acknowledged = cursor(lane);
    lane.streaming = native.isStreaming; lane.ready = true; state();
  })();
  return lane;
}
/** The lane a view of this thread attaches to: the primary's, or a bound thread's own (started on first attach). */
async function laneFor(threadId: unknown) {
  if (typeof threadId !== 'string') throw new Error('Thread identity required');
  let lane = lanes.get(threadId);
  if (!lane) {
    const bound = bindingSchema.optional().parse(binding(threadId));
    if (threadId === primary || bound?.runtimeKind !== 'canonical' || bound.profile !== threadProfile(threadId)) throw new Error('Only the existing primary Exo thread or a bound Exo thread may attach');
    lane = launch(threadId, bound.profile, bound.sessionFile, join(OWNER_DIR, 'projection', `${threadId}.json`), l => {
      state(); lanes.delete(l.threadId); l.client?.destroy(); state();
    });
    try { await lane.startup; } catch (e) { lanes.delete(threadId); await lane.pi?.close(); state(); throw e; }
  }
  await lane.startup;
  return lane;
}

let resolveReady: () => void, rejectReady: (e: Error) => void;
const startup = new Promise<void>((resolve,reject) => { resolveReady = resolve; rejectReady = reject; });
void startup.catch(() => {});
const server = createServer(socket => {
  let buffer = '', lane: Lane | undefined; socket.setEncoding('utf8');
  socket.on('error', () => {});
  socket.on('close', () => { if (lane && lane.client === socket) { lane.client = undefined; lane.attached = false; state(); } });
  socket.on('data', chunk => {
    buffer += chunk; let at: number;
    while ((at = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0,at); buffer = buffer.slice(at+1);
      void (async () => {
        let m: OwnerLine | undefined;
        try {
          const value: unknown = JSON.parse(line);
          // A line that is no object has no command (its reply would carry no id).
          if (!isRecord(value)) throw new Error('Owner line must be a JSON object');
          m = value; await startup;
          const p = lanePrimary()!;
          // Exosurface page commands (same as the clone's owner): idle-only, revision-checked commits by code; no model
          // call and no view attachment. Same-user accident guards, not a sandbox.
          if (m.type === 'canvas-data' || m.type === 'canvas-restore') {
            // A thread's page command reaches only that thread's Pi and pages folder (#68).
            const page = m.threadId === primary ? p : await laneFor(m.threadId);
            if (page.streaming || JSON.stringify(m.request).length > 20000) throw new Error('Idle Exo page command required'); // 20000: MAX_OWNER_COMMAND_UNITS (legacy/surface/src/canvas-input.ts)
            const before = pagesOf(page).revision;
            if (m.type === 'canvas-data' && before !== pageRequest(m).revision) { write(socket, { kind: 'response', id: m.id, ok: false, error: `stale_revision ${String(before)}` }); return; }
            if (m.type === 'canvas-data') {
              const { commands } = piCommandsSchema.parse(await page.pi.send('get_commands'));
              if (!commands.some(c => c.name === 'workspace-data' && c.source === 'extension')) throw new Error('No workspace-data command in this Pi; edit refused');
            }
            const message = (m.type === 'canvas-data' ? '/workspace-data ' : '/workspace-restore ') + JSON.stringify(m.request);
            const sent = piPromptSchema.parse(await promptWithPrimaryModel(page.pi, undefined, () => page.pi.send('prompt', { message })));
            if (m.type === 'canvas-data' && sent?.disposition !== 'handled') { write(socket, { kind: 'response', id: m.id, ok: false, error: 'not_applied' }); return; }
            const after = pagesOf(page).revision;
            write(socket, after === before + 1 ? { kind: 'response', id: m.id, ok: true, data: { revision: after } } : { kind: 'response', id: m.id, ok: false, error: `not_applied ${String(after)}` }); return;
          }
          if (m.type === 'canvas-press') {
            // A press's button label and the page a send or press came from (legacy/surface/src/press-line.ts), journaled in
            // that thread's Pi just before the message is sent.
            const page = m.threadId === primary ? p : await laneFor(m.threadId);
            if (page.streaming || JSON.stringify(m.request).length > 20000) throw new Error('Idle Exo page command required');
            // Pi takes a "/name" prompt as the person's message unless an extension registered that name: a record is sent only
            // to a Pi whose page extension takes it, else it is skipped (never a message the model or the person sees).
            const { commands } = piCommandsSchema.parse(await page.pi.send('get_commands'));
            if (!commands.some(c => c.name === 'workspace-press' && c.source === 'extension')) throw new Error('No workspace-press command in this Pi; record skipped');
            const request = pageRequest(m), initiating = request.page;
            const sent = piPromptSchema.parse(await promptWithPrimaryModel(page.pi, undefined, () => page.pi.send('prompt', { message: '/workspace-press ' + JSON.stringify({ label: request.label, line: request.line, page: initiating }) })));
            // Pi reports a registered command as handled even when its handler throws. Verify committed promotion.
            if (initiating !== undefined && pagesOf(page).snapshot?.layout?.focus !== initiating) throw new Error('Initiating page promotion was not committed');
            write(socket, sent?.disposition === 'handled' ? { kind: 'response', id: m.id, ok: true, data: {} } : { kind: 'response', id: m.id, ok: false, error: 'not_applied' }); return;
          }
          if (m.type === 'canvas-turn') {
            // A person's whole turn (legacy/surface/src/persons-turn.ts), kept in that thread's Pi just before its message is
            // sent: idle-only and only to a Pi whose page extension takes it, as a press's record above.
            const page = m.threadId === primary ? p : await laneFor(m.threadId), turn = turnSchema.parse(m.request); assertTurnCommand(turn);
            if (page.streaming) throw new Error('Idle Exo page command required');
            const { commands } = piCommandsSchema.parse(await page.pi.send('get_commands'));
            if (!commands.some(c => c.name === 'workspace-turn' && c.source === 'extension')) throw new Error('No workspace-turn command in this Pi; turn not kept');
            const { snapshot, revision } = pagesOf(page); let kept: number;
            try { kept = revision + turnCommits({ snapshot, get versions() { return sharedOf(page).versions(); } }, turn).length; }
            catch (e) { write(socket, { kind: 'response', id: m.id, ok: false, error: e instanceof Error ? e.message : String(e) }); return; }
            const sent = piPromptSchema.parse(await promptWithPrimaryModel(page.pi, undefined, () => page.pi.send('prompt', { message: '/workspace-turn ' + JSON.stringify(turn) })));
            // Handled, even when its handler threw: the revision and the page on stage say whether every page change was kept.
            const after = pagesOf(page);
            if (after.revision !== kept || (turn.input.page !== undefined && after.snapshot?.layout?.focus !== turn.input.page)) throw new Error('Page changes of the turn were not kept');
            write(socket, sent?.disposition === 'handled' ? { kind: 'response', id: m.id, ok: true, data: {} } : { kind: 'response', id: m.id, ok: false, error: 'not_applied' }); return;
          }
          if (m.type === 'hello') {
            const target = await laneFor(m.threadId);
            lane = target; target.client?.destroy(); target.client = socket; target.attached = false; state();
            write(socket, { kind: 'response', id: m.id, ok: true, data: { piPid: target.pi.pid, ownerPid: process.pid, profile: target.profile, journalReplay: 2 } }); return;
          }
          if (!lane) throw new Error('Primary view identity required');
          const own = lane;
          if (m.type === 'attach') {
            const snapshot = size(own.sessionFile);
            // Pi writes a new session's file only with its first message: nothing past the cursor, nothing to replay.
            const replayed = snapshot > own.acknowledged && replayJournal(own, socket, snapshot);
            if (!own.streaming && snapshot > own.acknowledged) {
              const checkpoint = ++own.sequence; own.checkpoints.set(checkpoint, snapshot);
              write(socket, { kind: 'event', event: { type: 'agent_settled', replayed: true }, checkpoint });
            } else if (own.streaming) {
              // Completed messages came from disk; only the current incomplete
              // message's live stream tail must be restored from RAM.
              let start = -1;
              for (const [i, v] of own.tail.entries()) if (v.event.type==='message_start') start=i;
              if (start >= 0 && !own.tail.slice(start).some(v=>v.event.type==='message_end')) {
                if (!replayed) write(socket,{kind:'event',event:{type:'agent_start',replayed:true}});
                for (const event of own.tail.slice(start)) write(socket,event);
              }
            }
            own.attached = true; state(); write(socket, { kind: 'response', id: m.id, ok: true, data: {} }); return;
          }
          if (m.type === 'ack') {
            const offset = typeof m.checkpoint === 'number' ? own.checkpoints.get(m.checkpoint) : undefined;
            if (offset !== undefined && offset >= own.acknowledged) { own.acknowledged = offset; save(own.cursorFile, { sessionFile: own.sessionFile, offset }); for (const [k,v] of own.checkpoints) if (v <= offset) own.checkpoints.delete(k); }
            return;
          }
          const allowed = ['prompt','get_state','get_commands','get_session_stats','abort','clear_queue','set_model','set_thinking_level'];
          const { id, type, ...fields } = m;
          if (typeof type !== 'string' || !allowed.includes(type)) throw new Error('Command outside owner view contract');
          const data: unknown = type === 'prompt' ? await promptWithPrimaryModel(own.pi, undefined, () => own.pi.send(type, fields)) : await own.pi.send(type, fields);
          write(socket, { kind: 'response', id, ok: true, data });
        } catch {
          // Never print provider output or credentials. Detailed native evidence
          // remains in Pi's authoritative session, not an extra gateway log.
          if (m?.id) write(socket,{ kind:'response',id:m.id,ok:false,error:'Owner request failed; native owner/state and session evidence must be checked' });
        }
      })();
    }
    if (buffer.length > 1024 * 1024) socket.destroy();
  });
});
server.on('error', () => { state('Gateway socket unavailable; no native lock takeover'); process.exitCode = 1; });
server.listen(OWNER_SOCKET, async () => {
  chmodSync(OWNER_SOCKET, 0o600); state();
  const p = launch(primary, CANONICAL_PROFILE, original.sessionFile, join(OWNER_DIR, 'projection.json'), l => {
    state('Native Pi exited; no automatic paid-work restart'); server.close(); l.client?.destroy();
  });
  try { await p.startup; resolveReady!(); }
  catch (e) { p.ready = false; state('Native startup failed; no lock takeover'); rejectReady!(e as Error); await p.pi?.close(); server.close(); }
});
async function shutdown() {
  if (shuttingDown) return; shuttingDown = true;
  for (const l of lanes.values()) l.ready = false;
  state('Explicit owner shutdown');
  for (const l of lanes.values()) l.client?.destroy();
  await Promise.all([...lanes.values()].map(l => l.pi?.close())); server.close();
}
process.on('SIGTERM', () => { void shutdown(); }); process.on('SIGINT', () => { void shutdown(); });
