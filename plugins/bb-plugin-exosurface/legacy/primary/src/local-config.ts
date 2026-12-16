// Machine-specific locations are never committed: they come from a local JSON file
// (EXO_CONFIG, default ~/.config/exo/exosurface.json), with "~/" expanded. Missing values are
// empty strings here and rejected by `requireLocal` where a process is actually launched.
// Another non-path key: "namer", the surface naming model, read fresh at each naming by surface-name.ts (namerChoice).
import { modelChoice, type ModelChoice } from '../../../src/config.ts';
import { z } from 'zod';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
export const LOCAL_CONFIG = process.env["EXO_CONFIG"] ?? join(homedir(), '.config', 'exo', 'exosurface.json');
const raw: Record<string, unknown> = existsSync(LOCAL_CONFIG) ? z.record(z.string(), z.unknown()).parse(JSON.parse(readFileSync(LOCAL_CONFIG, 'utf8')) as unknown) : {};
const expand = (p: string) => (p.startsWith('~/') ? join(homedir(), p.slice(2)) : p);
export function local(key: 'vault' | 'piCli' | 'optchat' | 'optchatCanvas' | 'playwright' | 'surfaceMain' | 'exosurfacePlugin' | 'primaryAgentDir' | 'primarySolProvider' | 'primaryStateDir' | 'primaryOptchatHome' | 'primaryProfile' | 'ownerLabel'): string {
  const v = raw[key];
  return typeof v === 'string' && v ? expand(v) : '';
}
export function requireLocal(value: string, key: string): string {
  if (!value || !existsSync(value)) throw new Error(`Set "${key}" in ${LOCAL_CONFIG} to an existing path`);
  return value;
}

/** An explicit main route pins this installation. Never silently fall back on a malformed pin. */
export function configuredMain(config: Record<string, unknown> = raw): ModelChoice | undefined {
  if (!Object.hasOwn(config, 'models')) return undefined;
  const models = z.record(z.string(), z.unknown()).safeParse(config['models']);
  if (models.success && !Object.hasOwn(models.data, 'main')) return undefined;
  const main = models.data?.['main'];
  if (!modelChoice(main) || ![main.provider, main.model].every(value => value === value.trim() && !value.startsWith('-'))) {
    throw new Error(`Invalid models.main in ${LOCAL_CONFIG}: expected {provider, model, thinking}`);
  }
  return main;
}
