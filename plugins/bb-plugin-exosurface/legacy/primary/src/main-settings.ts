import { createHash } from 'node:crypto';
import { parse } from 'smol-toml';
import { z } from 'zod';
import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const name = z.string().min(1).refine(v => v === v.trim() && !/\p{Cc}/u.test(v));
const id = name.refine(v => !v.startsWith('-'));
const choice = z.strictObject({ model: id, thinking: z.enum(['off','minimal','low','medium','high','xhigh','max']) });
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
    routes: z.record(id, z.array(name).min(1).refine(v => new Set(v).size === v.length)).optional(),
  }).optional(),
  providers: z.record(name, provider).optional(),
});
function decode(source: string, file: string) {
  let data: unknown;
  try { data = parse(source); } catch { throw Error('Malformed TOML in ' + file); }
  const result = settings.safeParse(data);
  if (!result.success) throw Error('Invalid ' + (result.error.issues[0]?.path.join('.') ?? 'settings') + ' in ' + file);
  return result.data;
}
export function resolveMain(defaults: string, personal: string) {
  const base = decode(defaults, 'defaults.toml'), own = decode(personal, 'exosurface.toml');
  const main = choice.parse({ ...base.models?.main, ...own.models?.main });
  const routes = { ...base.models?.routes, ...own.models?.routes };
  const providers = { ...base.providers, ...own.providers };
  for (const [model, names] of Object.entries(routes)) {
    for (const key of names) if (!Object.hasOwn(providers, key)) throw Error('Unknown provider ' + key + ' in models.routes.' + model);
  }
  const names = Object.hasOwn(routes, main.model) ? routes[main.model] : undefined;
  const route = (names ?? []).map(key => ({ name: key, ...provider.parse(providers[key]) }));
  // Confirm the running dispatcher has the same ordered definitions, not just the same model ID.
  const api = 'exo-main-' + createHash('sha256').update(JSON.stringify(route)).digest('hex');
  return { ...main, route, api };
}
export type Main = ReturnType<typeof resolveMain>;
export function readMain(root: string) {
  const packaged = join(root,'resources/config/defaults.toml');
  const defaults = readFileSync(existsSync(packaged) ? packaged : join(root,'../../config/defaults.toml'),'utf8');
  const file = join(homedir(),'.config/exo/exosurface.toml');
  return resolveMain(defaults, existsSync(file) ? readFileSync(file,'utf8') : '');
}
