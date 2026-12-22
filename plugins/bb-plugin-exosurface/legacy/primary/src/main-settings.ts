import { createHash } from 'node:crypto';
import { getBuiltinModels, getBuiltinProviders } from '@earendil-works/pi-ai/providers/all';
import { parse } from 'smol-toml';
import { closest } from './closest-model.ts';
import { z } from 'zod';
import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { ModelChoice } from '../../../src/config.ts';

const name = z.string().min(1).refine(v => v === v.trim() && !/\p{Cc}/u.test(v));
const id = name.refine(v => !v.startsWith('-'));
// vendor/ID, the vendor before the first slash and the rest the exact Pi model ID (spec #model-name), or a bare ID.
const modelName = id.refine(v => /^[^/-]/.test(v.slice(v.indexOf('/') + 1)) && !v.startsWith('/'));
const choice = z.strictObject({ model: modelName, thinking: z.enum(['off','minimal','low','medium','high','xhigh','max']) });
const provider = z.union([
  z.strictObject({ pi_provider: id.refine(v => !v.startsWith('exo-main')) }),
  z.strictObject({
    api: z.enum(['openai-responses','openai-completions','anthropic-messages']),
    base_url: z.url().refine(value => {
      if (!URL.canParse(value)) return false;
      const u = new URL(value);
      return !u.username && !u.password && !u.search && !u.hash && (u.protocol === 'https:' ||
        (u.protocol === 'http:' && ['127.0.0.1','localhost','[::1]'].includes(u.hostname)));
    }),
    api_key_env: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/),
  }),
]);
const settings = z.strictObject({
  models: z.strictObject({
    main: choice.partial().optional(),
    namer: choice.optional(),
    routes: z.record(id, z.array(name).min(1).refine(v => new Set(v).size === v.length)).optional(),
  }).optional(),
  providers: z.record(name, provider).optional(),
});
// A model's compaction point, keyed vendor/model (spec model-routing #compaction): shipped in defaults.toml, set or
// replaced per machine in exosurface.toml (#compact-personal).
const shipped = settings.extend({
  // The vendor is one Pi knows (an unknown reference otherwise); the model ID is not restricted.
  compaction: z.record(name.refine(v => /^[^/]+\/[^/].*$/.test(v) && (getBuiltinProviders() as string[]).includes(v.slice(0, v.indexOf('/')))), z.int().positive()).optional(),
});
function decode<S extends z.ZodType>(source: string, file: string, schema: S): z.output<S> {
  let data: unknown;
  try { data = parse(source); } catch { throw Error('Malformed TOML in ' + file); }
  const result = schema.safeParse(data);
  if (!result.success) throw Error('Invalid ' + (result.error.issues[0]?.path.join('.') ?? 'settings') + ' in ' + file);
  return result.data;
}
/** Each model's point by its Pi model ID, whatever provider serves it; also by its whole key, for IDs that carry the vendor. */
function resolveCompaction(defaults: string, personal: string) {
  const points = new Map<string, number>(), own = decode(personal, 'exosurface.toml', shipped).compaction ?? {};
  // A personal point replaces the shipped one under the same key, as resolveMain layers the main choice.
  for (const [key, point] of Object.entries({ ...decode(defaults, 'defaults.toml', shipped).compaction, ...own })) {
    const model = key.slice(key.indexOf('/') + 1);
    if (points.has(model)) throw Error('Conflicting compaction points for ' + model + (Object.hasOwn(own, key) ? ': compaction.' + key + ' in exosurface.toml' : ' in defaults.toml'));
    points.set(model, point).set(key, point);
  }
  return points;
}
interface Named { vendor?: string; model: string }
/** The vendor and Pi ID a model name means. A bare ID's vendor is the one whose settings key names that ID, else one whose
 *  Pi catalog lists it: several do for a resold model, so first one the settings name, then the smallest listed window. */
function nameModel(written: string, keys: readonly string[]): Named {
  const slash = written.indexOf('/');
  if (slash > 0) return { vendor: written.slice(0, slash), model: written.slice(slash + 1) };
  const vendorOf = (key: string) => key.slice(0, Math.max(key.indexOf('/'), 0)) || key;
  const listed: string[] = getBuiltinProviders().flatMap(vendor => getBuiltinModels(vendor).filter(m => m.id === written))
    .sort((a, b) => a.contextWindow - b.contextWindow).map(m => m.provider);
  const naming = keys.find(key => key === vendorOf(key) + '/' + written);
  const vendor = naming === undefined ? keys.map(vendorOf).find(v => listed.includes(v)) ?? listed[0] : vendorOf(naming);
  return { ...(vendor && { vendor }), model: written };
}
/** A table keyed by vendor or model: the model's own entry (vendor/ID, then its bare ID), else its vendor's. */
function entryFor<T>(table: Readonly<Record<string, T>>, { vendor, model }: Named): T | undefined {
  const key = [vendor && vendor + '/' + model, model, vendor].find(k => k && Object.hasOwn(table, k));
  return key ? table[key] : undefined;
}
function resolveMain(defaults: string, personal: string) {
  const base = decode(defaults, 'defaults.toml', shipped), own = decode(personal, 'exosurface.toml', shipped);
  if (own.models?.namer) throw Error('Invalid models.namer in exosurface.toml: "namer" in exosurface.json sets the naming model');
  resolveCompaction(defaults, personal);
  const main = choice.parse({ ...base.models?.main, ...own.models?.main });
  const routes = { ...base.models?.routes, ...own.models?.routes };
  const providers = { ...base.providers, ...own.providers };
  for (const [model, names] of Object.entries(routes)) {
    for (const key of names) if (!Object.hasOwn(providers, key)) throw Error('Unknown provider ' + key + ' in models.routes.' + model);
  }
  const named = nameModel(main.model, Object.keys({ ...routes, ...own.compaction, ...base.compaction }));
  const names = entryFor(routes, named);
  const route = (names ?? []).map(key => ({ name: key, ...provider.parse(providers[key]) }));
  // Confirm the running dispatcher has the same ordered definitions, not just the same model ID.
  const api = 'exo-main-' + createHash('sha256').update(JSON.stringify(route)).digest('hex');
  // What Pi's own catalog says of the vendor, for the running Pi (main-stream.ts): its closest model to the chosen one, and its IDs.
  const vendor = getBuiltinProviders().find(p => p === named.vendor), catalog = vendor ? getBuiltinModels(vendor) : [];
  return { ...main, ...named, route, api, listed: closest(named.model, catalog), vendorIds: catalog.map(m => m.id) };
}
export type Main = ReturnType<typeof resolveMain>;
function read(root: string) {
  const packaged = join(root,'resources/config/defaults.toml');
  const defaults = readFileSync(existsSync(packaged) ? packaged : join(root,'../../config/defaults.toml'),'utf8');
  const file = join(homedir(),'.config/exo/exosurface.toml');
  return { defaults, personal: existsSync(file) ? readFileSync(file,'utf8') : '' };
}
export function readMain(root: string) {
  const { defaults, personal } = read(root);
  return resolveMain(defaults, personal);
}
/** The model that names new surfaces, as defaults.toml ships it (spec #source). */
export function shippedNamer(root: string): ModelChoice {
  const namer = decode(read(root).defaults, 'defaults.toml', shipped).models?.namer;
  const named = namer && nameModel(namer.model, []);
  if (!namer || !named?.vendor) throw Error('Invalid models.namer in defaults.toml');
  return { provider: named.vendor, model: named.model, thinking: namer.thinking };
}
/** The point a Pi model compacts at, in tokens, or undefined when it has none. Throws the configuration error, as readMain. */
export function compactionPoint(root: string, model: string) {
  const { defaults, personal } = read(root);
  return resolveCompaction(defaults, personal).get(model);
}
