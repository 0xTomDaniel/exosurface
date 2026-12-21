// Exo's compaction point (#370, spec model-routing "Where each model compacts"): Pi's trigger-compact pattern
// (pi-coding-agent examples/extensions/trigger-compact.ts). As a turn ends past its model's point, ask Pi to compact;
// Pi does the compaction. The point is the model's resolved setting (legacy/primary/src/main-settings.ts), never a
// number here; a model with none compacts where Pi would, and the surface's diagnostics (its feedback status, as
// model-routing's configuration diagnostics) name that model (#371). Loaded by every Exo launch that keeps a session
// (legacy/primary/src/runtime.ts, src/owner-runtime.ts); kept apart so the kit's own extension can replace it.
// Built bundled to dist/compaction-point.js (build.mjs): the owner graph loads it by path, never imports it.
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { compactionPoint } from '../legacy/primary/src/main-settings.ts';
import { pluginRoot } from './config.ts';

export default function compactAtPoint(pi: ExtensionAPI) {
  const root = pluginRoot(import.meta.url), points = new Map<string, number | undefined>();
  const pointOf = (model: string) => { if (!points.has(model)) points.set(model, compactionPoint(root, model)); return points.get(model); };
  let compacting = false;
  const diagnose = (ctx: ExtensionContext) => {
    if (ctx.model) ctx.ui.setStatus('exo-compaction', pointOf(ctx.model.id) === undefined ? `${ctx.model.id} has no compaction point; Pi compacts at its own default` : undefined);
  };
  pi.on('session_start', (_event, ctx) => { diagnose(ctx); });
  pi.on('model_select', (_event, ctx) => { diagnose(ctx); });
  pi.on('turn_end', (event, ctx) => {
    // A turn that called tools continues the run; Pi's compact() would abort it, so the run's last turn decides.
    if (compacting || !ctx.model || (event.message.role === 'assistant' && event.message.stopReason === 'toolUse')) return;
    const point = pointOf(ctx.model.id), tokens = ctx.getContextUsage()?.tokens;
    if (point === undefined || tokens === undefined || tokens === null || tokens <= point) return;
    compacting = true;
    ctx.compact({ onComplete: () => { compacting = false; }, onError: () => { compacting = false; } });
  });
}
