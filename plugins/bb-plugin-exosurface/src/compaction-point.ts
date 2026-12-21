// Exo's compaction point (#370; rule: docs/specs/model-routing.spec.html#compaction), after Pi's trigger-compact example
// (pi-coding-agent examples/extensions/trigger-compact.ts). The point comes from legacy/primary/src/main-settings.ts.
// Loaded by legacy/primary/src/runtime.ts and src/owner-runtime.ts; kept apart so the kit's own extension can replace it.
// Built bundled to dist/compaction-point.js (build.mjs): the owner graph loads it by path, never imports it.
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { compactionPoint } from '../legacy/primary/src/main-settings.ts';
import { pluginRoot } from './config.ts';

export default function compactAtPoint(pi: ExtensionAPI) {
  const root = pluginRoot(import.meta.url), points = new Map<string, number | undefined>();
  const pointOf = (model: string) => { if (!points.has(model)) points.set(model, compactionPoint(root, model)); return points.get(model); };
  let compacting = false;
  pi.on('turn_end', (event, ctx) => {
    // A turn that called tools continues the run; Pi's compact() would abort it, so the run's last turn decides.
    if (compacting || !ctx.model || (event.message.role === 'assistant' && event.message.stopReason === 'toolUse')) return;
    const point = pointOf(ctx.model.id), tokens = ctx.getContextUsage()?.tokens;
    if (point === undefined || tokens === undefined || tokens === null || tokens <= point) return;
    compacting = true;
    ctx.compact({ onComplete: () => { compacting = false; }, onError: () => { compacting = false; } });
  });
}
