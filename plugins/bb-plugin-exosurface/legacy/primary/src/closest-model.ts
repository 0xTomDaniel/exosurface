// The model whose capabilities a chosen model takes (spec model-routing #unlisted). Shared by main-settings.ts, over Pi's
// own catalog, and main-stream.ts, over the models registered with the running Pi.
import type { Api, Model } from '@earendil-works/pi-ai';

/** An ID's version numbers, without a release date (20251101, 2024-11-20, 04-2026). */
const version = (id: string) => (id.replace(/(?:\d{2}-){0,2}\d{4,}(?:-\d{2}){0,2}/g, '').match(/\d+/g) ?? []).join('.');
/** The listed model itself, else the one with the closest ID: the longest shared prefix, then the newest version, then the
 *  smallest window. */
export function closest(id: string, listed: readonly Model<Api>[]) {
  const shared = (m: Model<Api>) => { let n = 0; while (n < id.length && m.id[n] === id[n]) n++; return n; };
  return listed.find(m => m.id === id) ?? [...listed].sort((a, b) => shared(b) - shared(a) ||
    version(b.id).localeCompare(version(a.id), 'en', { numeric: true }) || a.contextWindow - b.contextWindow)[0];
}
