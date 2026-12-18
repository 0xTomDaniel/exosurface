import { z } from 'zod';
import { main, primaryModelDefinition } from './state.ts';

interface Rpc { send(type: string, fields?: Record<string, unknown>): Promise<unknown> }
// Pi get_state and its model are extensible SDK records (session metadata,
// capabilities, pricing and adapter options). Project only the fields used for
// selection and busy-state checks; strict rejection of unrelated fields would
// block valid Pi sessions. host.ts extends this projection for session identity.
export const rpcState = z.object({
  model: z.object({ provider: z.string(), id: z.string(), api: z.string().optional() }).nullish(),
  thinkingLevel: z.string().optional(),
  isStreaming: z.boolean().optional(),
  isCompacting: z.boolean().optional(),
  pendingMessageCount: z.number().optional(),
});
export class MainSelectionError extends Error {}

export async function promptWithPrimaryModel<T>(rpc: Rpc, _picked: unknown, prompt: () => Promise<T>): Promise<T> {
  if (!main.route.length) throw new MainSelectionError('Configure models.routes for ' + main.model + ' in exosurface.toml');
  const target = primaryModelDefinition(), before = rpcState.parse(await rpc.send('get_state'));
  const modelChanged = before.model?.provider !== target.provider || before.model.id !== target.modelId || before.model.api !== main.api;
  const thinkingChanged = before.thinkingLevel !== target.thinking;
  if (modelChanged || thinkingChanged) {
    if (before.isStreaming || before.isCompacting || before.pendingMessageCount)
      throw new Error('Wait for primary Exo to become idle before changing its model');
    if (modelChanged) await rpc.send('set_model', { provider: target.provider, modelId: target.modelId });
    // Switching a model can clamp thinking, so reapply even if the old model was already high.
    await rpc.send('set_thinking_level', { level: target.thinking });
    const actual = rpcState.parse(await rpc.send('get_state'));
    if (actual.model?.provider !== target.provider || actual.model.id !== target.modelId || actual.model.api !== main.api || actual.thinkingLevel !== target.thinking)
      throw new MainSelectionError('Pi did not confirm the selected model and reasoning; message was not sent');
  }
  return prompt();
}
