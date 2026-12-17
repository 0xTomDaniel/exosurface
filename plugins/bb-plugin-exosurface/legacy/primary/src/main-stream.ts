import { createHash } from 'node:crypto';
import { z } from 'zod';
import { createAssistantMessageEventStream, getSupportedThinkingLevels, type AssistantMessage } from '@earendil-works/pi-ai';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import type { Main } from './main-settings.ts';

// A status may rule out execution (auth, rate limiting). A gateway outage alone
// cannot: it could have lost a completed upstream response. Provider text can
// veto a retry, never authorize one, and is not part of a diagnostic.
// Only a provider's explicit overload rejection qualifies, not a generic
// service_unavailable from a gateway. Extra fields (e.g. usage) fail closed.
const overload = z.strictObject({
  type: z.literal('error').optional(), request_id: z.string().optional(),
  error: z.strictObject({ type: z.literal('overloaded_error'), message: z.string() }),
});
const terminal = /policy|refus|safety|invalid.request|content.filter|cancel|aborted|outcome unknown/i;
async function rejectedBeforeExecution(response: Response) {
  if (![401, 429, 503, 529].includes(response.status)) return '';
  const text = await response.clone().text();
  if (terminal.test(text)) return '';
  if (response.status === 401) return 'credentials unavailable';
  if (response.status === 429) return 'limited';
  let body: unknown;
  try { body = JSON.parse(text); } catch { return ''; }
  return overload.safeParse(body).success ? 'unavailable' : '';
}

// Pi extensions may replace the final payload. Keep provider-specific encodings
// (including thinking budgets), but never let a hook change the confirmed pair.
function wireChoice(payload: unknown) {
  if (!payload || typeof payload !== 'object') return undefined;
  return JSON.stringify({
    model: 'model' in payload ? payload.model : undefined,
    reasoning: 'reasoning' in payload ? payload.reasoning : undefined,
    effort: 'reasoning_effort' in payload ? payload.reasoning_effort : undefined,
    thinking: 'thinking' in payload ? payload.thinking : undefined,
    output: 'output_config' in payload ? payload.output_config : undefined,
  });
}

// Pi owns both the agent loop and the physical requests. Never resubmit a prompt,
// create a second user message or retry a tool continuation on a different route.
export function registerMain(pi: ExtensionAPI, main: Main) {
  const model = { id: main.model, name: main.model, reasoning: true, input: ['text','image'] as ('text'|'image')[],
    thinkingLevelMap: { xhigh: 'xhigh', max: 'max' }, contextWindow: 128000, maxTokens: 8192,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
  const providers = main.route.map(entry => {
    if ('pi_provider' in entry) return entry.pi_provider;
    const provider = 'exo-main-api-' + createHash('sha256').update(entry.name).digest('hex').slice(0, 24);
    pi.registerProvider(provider, { api: entry.api, baseUrl: entry.base_url, apiKey: '$' + entry.api_key_env, models: [model] });
    return provider;
  });
  let ctx: ExtensionContext | undefined;
  let locked: number | undefined;
  let stopped = false;
  let attempts: string[] = [];
  pi.on('session_start', (_event, context) => { ctx = context; });
  pi.on('agent_settled', () => { locked = undefined; stopped = false; attempts = []; });
  pi.on('cache_warming_decision', () => ({ action: 'stop' as const }));
  pi.registerProvider('exo-main', {
    api: main.api, apiKey: 'local-dispatch', baseUrl: 'http://127.0.0.1', models: [model],
    streamSimple(selected, context, options) {
      const output = createAssistantMessageEventStream();
      const signal = options?.signal;
      let active = '';
      const stop = (reason: string, partial?: AssistantMessage) => {
        stopped = true;
        const stopReason = signal?.aborted || partial?.stopReason === 'aborted' ? 'aborted' : 'error';
        const errorMessage = [...attempts, reason].join('; ');
        ctx?.ui.setStatus('exo-provider', errorMessage);
        const error: AssistantMessage = { role: 'assistant', provider: selected.provider, model: selected.id, api: selected.api,
          timestamp: Date.now(), content: partial?.content ?? [], stopReason, errorMessage,
          usage: partial?.usage ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { ...model.cost, total: 0 } } };
        output.push({ type: 'error', reason: stopReason, error });
      };
      async function run() {
        if (!ctx || stopped || selected.api !== main.api || selected.provider !== 'exo-main' || selected.id !== main.model ||
          (options?.reasoning ?? 'off') !== main.thinking) { stop('Unconfirmed main model or thinking'); return; }
        if (locked === undefined) ctx.ui.setStatus('exo-provider', undefined);
        const registry = ctx.modelRegistry;
        for (const [index, entry] of main.route.entries()) {
          if (locked !== undefined && locked !== index) continue;
          const provider = providers[index];
          if (!provider) { stop('Missing provider'); return; }
          const physical = registry.find(provider, main.model);
          const label = entry.name + ': ';
          active = label;
          if (physical?.provider !== provider || physical.id !== main.model || physical.api === 'pi-virtual' ||
            physical.api === main.api || !getSupportedThinkingLevels(physical).includes(main.thinking) ||
            ('api' in entry && (physical.api !== entry.api || physical.baseUrl !== entry.base_url))) {
            stop(label + 'Pi cannot confirm ' + main.model + ' at ' + main.thinking); return;
          }
          if (signal?.aborted) { stop(label + 'cancelled'); return; }
          if (('api_key_env' in entry && !process.env[entry.api_key_env]) || !registry.hasConfiguredAuth(physical)) {
            attempts.push(label + 'credentials unavailable');
            continue;
          }
          let rejection = '';
          let sent = false;
          const outcome = { uncertain: false, mismatch: false };
          // Capture the HTTP result, not an error string which could quote arbitrary provider text.
          // Refuse redirects and opaque retries. Timeouts and lost responses do not prove non-execution.
          const request: typeof fetch = async (input, init) => {
            if (sent) { rejection = ''; throw Error('Duplicate request blocked'); }
            sent = true;
            try {
              const response = await fetch(input, { ...init, redirect: 'error' });
              outcome.uncertain = response.ok || response.status >= 500;
              rejection = await rejectedBeforeExecution(response);
              return response;
            } catch (error) {
              outcome.uncertain = true;
              const cause = error instanceof Error ? error.cause : undefined;
              if (cause instanceof Error && 'code' in cause && ['ECONNREFUSED','ENOTFOUND','EAI_AGAIN'].includes(String(cause.code))) {
                rejection = 'connection unavailable';
              }
              throw error;
            }
          };
          // Do not pass dispatcher credentials or headers. Pi resolves this provider's own login.
          const events = registry.streamSimple(physical, context, {
            ...(signal && { signal }), ...(options?.reasoning && { reasoning: options.reasoning }), maxRetries: 0, transport: 'sse', fetch: request,
            ...(options?.sessionId && { sessionId: options.sessionId }),
            async onPayload(payload, model) {
              const before = wireChoice(payload);
              const replacement = await options?.onPayload?.(payload, model);
              const final = replacement === undefined ? payload : replacement;
              if (wireChoice(final) !== before || (final && typeof final === 'object' && 'model' in final && final.model !== main.model)) {
                outcome.mismatch = true;
                throw Error('Pi request settings changed');
              }
              return replacement;
            },
          });
          let advance = false;
          for await (const event of events) {
            if (event.type === 'error') {
              if (outcome.mismatch) { stop(label + 'Pi cannot confirm ' + main.model + ' at ' + main.thinking); return; }
              const message = event.error.errorMessage ?? '';
              if (locked === undefined && rejection && !event.error.content.length && !event.error.usage.totalTokens && !signal?.aborted && event.reason !== 'aborted' &&
                !terminal.test(message)) {
                attempts.push(label + rejection);
                advance = true;
                break;
              }
              stop(label + (signal?.aborted || event.reason === 'aborted' ? 'cancelled' :
                locked !== undefined || outcome.uncertain ? 'interrupted' : 'request rejected or unconfirmed'), event.error); return;
            }
            locked = index;
            if (event.type === 'done') {
              pi.appendEntry('exo.main.provider', { name: entry.name, model: main.model, thinking: main.thinking, attempts });
              ctx.ui.setStatus('exo-provider', [...attempts, entry.name].join('; '));
              output.push(event);
              return;
            }
            output.push(event);
          }
          if (!advance) { stop(label + 'interrupted'); return; }
        }
        stop('No provider available for ' + main.model);
      }
      void run().catch(() => { stop(active + 'Pi request interrupted'); });
      return output;
    },
  });
}
