// Stock OptChat with Pi's working context left native (#358, ADR 0004; spec conversation-memory#trunk). Each surface's Pi
// keeps its own ordered history and compacts it natively; OptChat still owns the profile, archives the exchange
// independently and offers its retrieval tools. This entry loads the OptChat source named by EXO_OPTCHAT_SOURCE (the
// local OptChat checkout, as Pi's `-e <dir>` would) and registers it with everything except the three ways it would take
// over Pi's context: its context_with_system view (archive summaries in place of the native messages), its cancelling of
// Pi compaction, and its system prompt describing that view. Pi's own ordered messages reach the model, system messages first. A tool result OptChat shortens for its archive stays whole
// in Pi's own history.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { reconcileArchive, watchArchives } from './archive-reconcile.ts';

const optchatPackage = z.object({ pi: z.strictObject({ extensions: z.tuple([z.string()]), image: z.string().optional() }) });
const optchatModule = z.object({ default: z.custom<(pi: ExtensionAPI) => unknown>(v => typeof v === 'function', 'OptChat exports no extension factory') });

/** The OptChat extension file a source path names: the file itself, or the one extension its package declares. */
function entry(source: string) {
  if (!statSync(source).isDirectory()) return source;
  const [file] = optchatPackage.parse(JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'))).pi.extensions;
  return join(source, file);
}

/** Pi as OptChat may use it: the same API, with OptChat's context handlers kept off Pi's working context. */
function archiveOnly(pi: ExtensionAPI): ExtensionAPI {
  type Handler = (event: never, ctx: never) => unknown;
  const register = pi.on.bind(pi) as (event: string, handler: Handler) => () => void;
  const on = (event: string, handler: Handler): () => void => {
    if (event === 'context_with_system' || event === 'session_before_compact') return () => { /* never registered */ };
    if (event === 'before_agent_start') return pi.on(event, async (e, ctx) => {
      const { customPrompt } = e.systemPromptOptions;
      await (handler as (event: typeof e, c: typeof ctx) => unknown)(e, ctx);
      if (customPrompt === undefined) delete e.systemPromptOptions.customPrompt; else e.systemPromptOptions.customPrompt = customPrompt;
    });
    if (event === 'message_end') return pi.on(event, async (e, ctx) => {
      const result = await (handler as (event: typeof e, c: typeof ctx) => unknown)(e, ctx);
      return e.message.role === 'toolResult' ? undefined : result as undefined;
    });
    return register(event, handler);
  };
  return new Proxy(pi, { get: (target, key) => key === 'on' ? on : Reflect.get(target, key, target) as unknown });
}

export default async function nativeOptchat(pi: ExtensionAPI) {
  const source = process.env['EXO_OPTCHAT_SOURCE'];
  if (!source) throw new Error('EXO_OPTCHAT_SOURCE must name the OptChat source');
  const optchat = optchatModule.parse(await import(pathToFileURL(entry(source)).href));
  // Pi journals the system prompt where it was first set, which can follow a message (the set-up run's); the request keeps
  // its system messages first, as OptChat's own context did, and every other message in Pi's order.
  pi.on('context_with_system', e => e.messages[0]?.role === 'system' ? undefined : { messages: [...e.messages.filter(m => m.role === 'system'), ...e.messages.filter(m => m.role !== 'system')] });
  // Before OptChat opens the profile's memory (its session_start, registered after this one) and while its lock is free: the
  // originals this surface's session holds and the archive lacks are added to the archive (#360, archive-reconcile.ts).
  pi.on('session_start', async (_e, ctx) => {
    const profile = pi.getFlag('optchat-profile'), home = process.env['OPTCHAT_HOME'], sessionFile = ctx.sessionManager.getSessionFile();
    if (typeof profile !== 'string' || !home || !sessionFile || !existsSync(sessionFile)) return;
    try { await reconcileArchive({ optchat: source, profileDir: join(home, 'profiles', profile), sessionFile, surface: process.env['EXO_SURFACE'] ?? profile }); }
    catch (error) { ctx.ui.notify(`Earlier originals not added to the archive: ${error instanceof Error ? error.message : String(error)}`, 'error'); }
  });
  // Pi's compaction never shortens a stored original (spec conversation-memory K3, #361): when Pi compacts, the originals
  // OptChat's archive holds shortened or lacks are appended in full through the archive OptChat holds, under its own profile
  // lock: at once those of earlier runs (OptChat logged them when they settled), and once the run settles, after OptChat has
  // logged it (its agent_settled, registered before this one), the run's own.
  // An OptChat source without OptChat's archive modules leaves Exo running: only a compaction then reports why.
  const reconcileOpen = await watchArchives(source).catch((error: unknown) => (): never => { throw error instanceof Error ? error : new Error(String(error)); });
  let compacted = false, logged: string | undefined;
  const reconcile = (ctx: ExtensionContext, through?: string) => {
    const profile = pi.getFlag('optchat-profile'), home = process.env['OPTCHAT_HOME'], sessionFile = ctx.sessionManager.getSessionFile();
    if (typeof profile !== 'string' || !home || !sessionFile || !existsSync(sessionFile)) return;
    try { reconcileOpen({ profileDir: join(home, 'profiles', profile), sessionFile, surface: process.env['EXO_SURFACE'] ?? profile, ...(through === undefined ? {} : { through }) }); }
    catch (error) { ctx.ui.notify(`Originals compacted out of the conversation not added to the archive: ${error instanceof Error ? error.message : String(error)}`, 'error'); }
  };
  pi.on('before_agent_start', (_e, ctx) => { logged = ctx.sessionManager.getEntries().at(-1)?.id; });
  pi.on('session_compact', (_e, ctx) => { compacted = true; if (logged !== undefined) reconcile(ctx, logged); });
  await optchat.default(archiveOnly(pi));
  pi.on('agent_settled', (_e, ctx) => { if (compacted) { compacted = false; reconcile(ctx); } });
  // Exo can search this surface's archive (spec conversation-memory, Modular boundaries): OptChat's search tool, which its
  // profile setting would otherwise leave off, is active for every turn.
  pi.on('before_agent_start', () => { const tools = pi.getActiveTools(); if (!tools.includes('search')) pi.setActiveTools([...tools, 'search']); });
}
