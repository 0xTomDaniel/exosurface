// The plugin root and the model choice shape.
//
// Nothing here reads or writes at import time.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isRecord } from './store.ts';

// Pi's and OptChat's own thinking levels (OptChat src/profiles.ts THINKING, Pi --thinking).
const THINKING = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
type Thinking = (typeof THINKING)[number];
export interface ModelChoice { provider: string; model: string; thinking: Thinking }

/** The plugin root (directory holding this package.json), wherever BB or the release installs it. */
export function pluginRoot(from = import.meta.url): string {
  let dir = dirname(fileURLToPath(from));
  for (let i = 0; i < 6; i++) {
    const pkg = join(dir, 'package.json');
    if (existsSync(pkg)) { try { const manifest: unknown = JSON.parse(readFileSync(pkg, 'utf8')); if (isRecord(manifest) && manifest['name'] === 'bb-plugin-exosurface') return dir; } catch {} }
    dir = dirname(dir);
  }
  throw new Error('bb-plugin-exosurface package root not found');
}

export function modelChoice(value: unknown): value is ModelChoice {
  return isRecord(value) && typeof value["provider"] === 'string' && !!value["provider"].trim() && typeof value["model"] === 'string' && !!value["model"].trim()
    && THINKING.includes(value["thinking"] as Thinking);
}
