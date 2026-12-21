// Exo's compaction point (#370; rule: docs/specs/model-routing.spec.html#compaction), after Pi's trigger-compact example
// (pi-coding-agent examples/extensions/trigger-compact.ts). The point is the launched model's resolved value, as its
// launcher passes it (src/compaction-launch.ts); the extension reads no settings.
// A model with none gets a diagnostics line in its surface's feedback statuses, as model-routing's configuration
// diagnostics (#371; rule: docs/specs/model-routing.spec.html#compact-none).
// Loaded by legacy/primary/src/runtime.ts and src/owner-runtime.ts; kept apart so the kit's own extension can replace it.
// Built bundled to dist/compaction-point.js (build.mjs): the owner graph loads it by path, never imports it.
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { z } from 'zod';

// The launcher's values: a whole number of tokens, or 'none'. Absent (no launcher), the model has no point.
const launched = z.strictObject({
  model: z.string().min(1).optional(),
  point: z.union([z.literal('none'), z.string().regex(/^[1-9][0-9]*$/).transform(Number)]).optional(),
});

export default function compactAtPoint(pi: ExtensionAPI) {
  const { model: launchedModel, point: launchedPoint } = launched.parse({ model: process.env['EXO_COMPACTION_MODEL'], point: process.env['EXO_COMPACTION_POINT'] });
  // The point belongs to the launched model; any other model Pi switches to has none from Exo.
  const pointOf = (model: string) => model === launchedModel && typeof launchedPoint === 'number' ? launchedPoint : undefined;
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
