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
// Compaction points, keyed by vendor, or by vendor/model as an override (spec model-routing #compaction): shipped in
// defaults.toml, set or replaced per machine in exosurface.toml (#compact-personal). Any vendor may be named.
const shipped = settings.extend({
  compaction: z.record(name.refine(v => /^[^/]+(\/[^/].*)?$/.test(v)), z.int().positive()).optional(),
});
function decode<S extends z.ZodType>(source: string, file: string, schema: S): z.output<S> {
  let data: unknown;
  try { data = parse(source); } catch { throw Error('Malformed TOML in ' + file); }
  const result = schema.safeParse(data);
  if (!result.success) throw Error('Invalid ' + (result.error.issues[0]?.path.join('.') ?? 'settings') + ' in ' + file);
  return result.data;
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
type Settings = z.output<typeof shipped>;
/** The settings keys that place a bare ID's vendor, in the order nameModel prefers them. */
const vendorKeys = (base: Settings, own: Settings) => Object.keys({ ...base.models?.routes, ...own.models?.routes, ...own.compaction, ...base.compaction });
function resolveMain(defaults: string, personal: string) {
  const base = decode(defaults, 'defaults.toml', shipped), own = decode(personal, 'exosurface.toml', shipped);
  if (own.models?.namer) throw Error('Invalid models.namer in exosurface.toml: "namer" in exosurface.json sets the naming model');
  const main = choice.parse({ ...base.models?.main, ...own.models?.main });
  const routes = { ...base.models?.routes, ...own.models?.routes };
  const providers = { ...base.providers, ...own.providers };
  for (const [model, names] of Object.entries(routes)) {
    for (const key of names) if (!Object.hasOwn(providers, key)) throw Error('Unknown provider ' + key + ' in models.routes.' + model);
  }
  const named = nameModel(main.model, vendorKeys(base, own));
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
/** What a launcher starts: the resolved main choice, its vendor named, or a Pi provider and model ID. */
export type Launched = Named | { provider: string; model: string };
/** The point a launched model compacts at, in tokens: its own, else its vendor's, a personal one replacing the shipped one
 *  under the same key; undefined when it has neither. A Pi choice's provider is its vendor only when neither a settings key
 *  nor Pi's catalog places the ID. Throws the configuration error, as readMain. */
export function compactionPoint(root: string, launched: Launched) {
  const { defaults, personal } = read(root);
  const base = decode(defaults, 'defaults.toml', shipped), own = decode(personal, 'exosurface.toml', shipped);
  const named = 'provider' in launched ? { vendor: launched.provider, ...nameModel(launched.model, vendorKeys(base, own)) } : launched;
  return entryFor({ ...base.compaction, ...own.compaction }, named);
}
