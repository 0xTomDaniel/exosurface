import { z } from 'zod';
import { configuredMain, local } from './local-config.ts';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, readdirSync, statSync } from 'node:fs';
export const HOME = local('primaryStateDir') || join(homedir(), '.exo-bb-spike');
// The plugin root, wherever it is checked out (symlinked install paths resolve to the real location). BB loads
// this module from legacy/primary/src (server) or a copied host artifact, so find the consolidated package root
// rather than assuming a fixed depth; keep the historical parent for unconsolidated copies.
function pluginRoot(start: string) {
  for (let dir = start, i = 0; i < 6; i++, dir = join(dir, '..')) {
    try { if (z.object({ name: z.string().optional() }).parse(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as unknown).name === 'bb-plugin-exosurface') return dir; } catch {}
  }
  return join(start, '..');
}
export const SOURCE = pluginRoot(fileURLToPath(new URL('.', import.meta.url))).replace(/\/$/, '');
export const PI_CLI = local('piCli');
export const OPTCHAT = local('optchat');
export function save(file: string, value: unknown) {
  mkdirSync(join(file, '..'), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${String(process.pid)}.tmp`;
  writeFileSync(temporary, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 }); renameSync(temporary, file);
}
export function load(file: string): any { return JSON.parse(readFileSync(file, 'utf8')); }
export function feedback(thread: string) {
  const file = join(HOME, 'feedback', `${thread}.json`);
  return existsSync(file) ? load(file) : { statuses: {}, notifications: [] };
}
export const bindingFile = (thread: string) => {
  if (!/^[a-zA-Z0-9_-]+$/.test(thread)) throw new Error('Invalid spike thread ID');
  return join(HOME, 'bindings', `${thread}.json`);
};
/** A thread's binding file (thread-profiles.ts, canonical-fresh.ts, host.ts write it): the fields its readers use. */
export const bindingSchema = z.object({ runtimeKind: z.string().optional(), profile: z.string().optional(), childId: z.string().optional(),
  sessionFile: z.string().optional(), commands: z.array(z.object({ name: z.string() })).optional() });
export function binding(thread: string) { const file = bindingFile(thread); return existsSync(file) ? load(file) : undefined; }
export const CANONICAL_HOME = local('primaryOptchatHome') || join(homedir(), '.optchat-exocortex-test');
export const CANONICAL_PROFILE = local('primaryProfile') || 'exo-optchat';
// A bound thread's own profile (#67, owner ruling option A): one OptChat profile and Pi per thread, same Exo.
const threadPrefix = `${CANONICAL_PROFILE.slice(0, 40)}-t`;
export const threadProfile = (threadId: string) => threadPrefix + createHash('sha256').update(threadId).digest('hex').slice(0, 16);
export const isThreadProfile = (profile: string) => profile.startsWith(threadPrefix) && /^[0-9a-f]{16}$/.test(profile.slice(threadPrefix.length));
/** A thread bound to its own canonical profile (thread-profiles.ts): a surface other than Home. */
export function isBoundThread(threadId: string) { const b = binding(threadId); return b?.runtimeKind === 'canonical' && !b.childId && b.profile === threadProfile(threadId); }
/** New surface (#68): the first message of a thread made by the thread_new RPC. Its admission binds the thread before any
 *  provider start; the bridge settles it without a turn, so the new thread starts with an empty activity. */
export const NEW_THREAD_PROMPT = '/exosurface-new-surface';

// Pages per bound thread (#68, spec pages-and-activity S2, S3): its page extensions keep their state (EXOSURFACE_HOME)
// and its owner state here, never in the primary's HOME.
export function threadPagesHome(threadId: string) { bindingFile(threadId); return join(HOME, 'threads', threadId); }
export function profileHome(profile: string) {
  if (profile !== CANONICAL_PROFILE && !isThreadProfile(profile)) throw new Error('Canonical route is bound only to exo-optchat');
  return CANONICAL_HOME;
}
const recentRuns = new Map<string, { mtime: number; rows: any[] }>();
export function runs(profile: string, limit?: number): any[] {
  if (!/^[a-z0-9_-]{1,64}$/.test(profile)) throw new Error('Invalid spike profile');
  const directory = join(profileHome(profile), 'profiles', profile, 'runs');
  if (!existsSync(directory)) return [];
  if (!limit) return readdirSync(directory).filter(f => f.endsWith('.optchat.json')).map(f => load(join(directory, f)));
  // Native metadata is atomically replaced: directory mtime invalidates this
  // bounded view cache. Historical reports aren't reread/transmitted per poll.
  const mtime = statSync(directory).mtimeMs, key = `${directory}:${String(limit)}`;
  const cached = recentRuns.get(key); if (cached?.mtime === mtime) return cached.rows;
  const rows = readdirSync(directory).filter(f => f.endsWith('.optchat.json'))
    .map(f => ({ f, at: statSync(join(directory,f)).mtimeMs })).sort((a,b) => b.at-a.at).slice(0,limit)
    .map(({f}) => { const r=load(join(directory,f));return {id:r.id,state:r.state,report:r.report?.slice(0,500),model:r.model,sessionFile:r.sessionFile,started:r.started,ended:r.ended}; });
  recentRuns.set(key,{mtime,rows});return rows;
}
const pin = configuredMain();
export const pinnedModel = pin ? 'exo-configured' : undefined;
// BB has no minimal level. Its picker describes the route; Pi receives the exact configured level.
const effort = pin?.thinking === 'off' ? 'none' : pin?.thinking === 'minimal' ? 'low' : pin?.thinking ?? 'high';
const reasoning: { supportedReasoningEfforts: { reasoningEffort: typeof effort; description: string }[]; defaultReasoningEffort: typeof effort } = {
  supportedReasoningEfforts: [{ reasoningEffort: effort, description: pin?.thinking ?? 'Existing Exo Opus setting' }],
  defaultReasoningEffort: effort,
};
export const CANONICAL_MODEL = pin && pinnedModel ? {
  id: pinnedModel, model: pinnedModel, displayName: `Exo — ${pin.model}`,
  description: `Configured in models.main: ${pin.provider}/${pin.model} (${pin.thinking})`, isDefault: true,
  ...reasoning,
} : { id: 'exo-opus-5-5', model: 'exo-opus-5-5', displayName: 'Exo — Opus 5.5 (exo-optchat)', description: 'Existing personal OptChat history; one canonical BB conversation', isDefault: true, ...reasoning };
// Models the primary Exo conversation can run on, picked in BB's model picker. Same session, history and memory;
// the choice is remembered (main-model.json) so restarts keep it. Auth comes from the owner's own Pi agent folder.
export const SOL_MODEL = { id: 'exo-gpt-6-1-sol', model: 'exo-gpt-6-1-sol', displayName: 'Exo — GPT-6.1 Sol (exo-optchat)', description: 'Same Exo history and memory, answered by GPT-6.1 Sol via the locally configured provider', isDefault: false, supportedReasoningEfforts: [{ reasoningEffort: 'high' as const, description: 'High' }], defaultReasoningEffort: 'high' as const };
export const pickerModels = pin ? [CANONICAL_MODEL] : [CANONICAL_MODEL, SOL_MODEL];
const EXO_MODELS: Record<string, { provider: string; modelId: string; thinking: string }> = pin ? {
  [CANONICAL_MODEL.id]: { provider: pin.provider, modelId: pin.model, thinking: pin.thinking },
} : {
  'exo-opus-5-5': { provider: 'anthropic', modelId: 'claude-opus-5-5', thinking: 'high' },
  'exo-gpt-6-1-sol': { provider: 'openai-codex', modelId: 'gpt-6.1-sol', thinking: 'high' },
};
// Optional primary-only provider route. Endpoint/auth/model definitions belong in that agent directory's models.json,
// never in this public repository. Without local overrides the existing Codex route is unchanged.
export function primaryModelDefinition(id: string, solProvider = local('primarySolProvider')) {
  if (!Object.hasOwn(EXO_MODELS, id)) throw new Error('Unsupported primary Exo model');
  return { ...EXO_MODELS[id], ...(id === SOL_MODEL.id && solProvider ? { provider: solProvider } : {}) };
}
export const isExoModel = (id: unknown): id is string => typeof id === 'string' && Object.hasOwn(EXO_MODELS, id);
export const mainModelFile = () => join(HOME, 'main-model.json');
export function mainModel(): string { if (pin) return CANONICAL_MODEL.id; try { const id = z.object({ id: z.unknown() }).parse(load(mainModelFile()) as unknown).id; return isExoModel(id) ? id : 'exo-opus-5-5'; } catch { return 'exo-opus-5-5'; } }
export const VAULT = local('vault');
