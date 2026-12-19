// Stock OptChat with Pi's working context left native (#358, ADR 0004; spec conversation-memory#trunk). Each surface's Pi
// keeps its own ordered history and compacts it natively; OptChat still owns the profile, archives the exchange
// independently and offers its retrieval tools. This entry loads the OptChat source named by EXO_OPTCHAT_SOURCE (the
// local OptChat checkout, as Pi's `-e <dir>` would) and registers it with everything except the three ways it would take
// over Pi's context: its context_with_system view (archive summaries in place of the native messages), its cancelling of
// Pi compaction, and its system prompt describing that view. Pi's own ordered messages reach the model, system messages first. A tool result OptChat shortens for its archive stays whole
// in Pi's own history.
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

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
  await optchat.default(archiveOnly(pi));
}
