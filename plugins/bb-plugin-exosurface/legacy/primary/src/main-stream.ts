import { createHash } from 'node:crypto';
import { createAssistantMessageEventStream, getSupportedThinkingLevels, type AssistantMessage } from '@earendil-works/pi-ai';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import type { Main } from './main-settings.ts';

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
  pi.on('session_start', (_event, context) => { ctx = context; });
  pi.on('agent_settled', () => { locked = undefined; stopped = false; });
  pi.on('cache_warming_decision', () => ({ action: 'stop' as const }));
  pi.registerProvider('exo-main', {
    api: main.api, apiKey: 'local-dispatch', baseUrl: 'http://127.0.0.1', models: [model],
    streamSimple(selected, context, options) {
      const output = createAssistantMessageEventStream();
      const signal = options?.signal;
      const attempts: string[] = [];
      const stop = (reason: string, partial?: AssistantMessage) => {
        stopped = true;
        const stopReason = signal?.aborted || partial?.stopReason === 'aborted' ? 'aborted' : 'error';
        const errorMessage = [...attempts, reason].join('; ');
        const error: AssistantMessage = { role: 'assistant', provider: selected.provider, model: selected.id, api: selected.api,
          timestamp: Date.now(), content: partial?.content ?? [], stopReason, errorMessage,
          usage: partial?.usage ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { ...model.cost, total: 0 } } };
        output.push({ type: 'error', reason: stopReason, error });
      };
      async function run() {
        if (!ctx || stopped || selected.api !== main.api || selected.provider !== 'exo-main' || selected.id !== main.model ||
          (options?.reasoning ?? 'off') !== main.thinking) { stop('Unconfirmed main model or thinking'); return; }
        const registry = ctx.modelRegistry;
        for (const [index, entry] of main.route.entries()) {
          if (locked !== undefined && locked !== index) continue;
          const provider = providers[index];
          if (!provider) { stop('Missing provider'); return; }
          const physical = registry.find(provider, main.model);
          const label = entry.name + ': ';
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
          // Capture the HTTP result, not an error string which could quote arbitrary provider text.
          // Refuse redirects and opaque retries. Timeouts and lost responses do not prove non-execution.
          const request: typeof fetch = async (input, init) => {
            if (sent) { rejection = ''; throw Error('Duplicate request blocked'); }
            sent = true;
            try {
              const response = await fetch(input, { ...init, redirect: 'error' });
              switch (response.status) {
                case 401: rejection = 'credentials unavailable'; break;
                case 429: rejection = 'limited'; break;
                case 503: case 529: rejection = 'unavailable'; break;
              }
              return response;
            } catch (error) {
              const cause = error instanceof Error ? error.cause : undefined;
              if (cause instanceof Error && 'code' in cause && ['ECONNREFUSED','ENOTFOUND','EAI_AGAIN'].includes(String(cause.code))) {
                rejection = 'connection unavailable';
              }
              throw error;
            }
          };
          // Do not pass dispatcher credentials or headers. Pi resolves this provider's own login.
          const events = registry.streamSimple(physical, context, {
            ...(signal && { signal }), ...(options?.reasoning && { reasoning: options.reasoning }), maxRetries: 0, fetch: request,
            ...(options?.sessionId && { sessionId: options.sessionId }), ...(options?.onPayload && { onPayload: options.onPayload }) });
          let advance = false;
          for await (const event of events) {
            if (event.type === 'error') {
              const message = event.error.errorMessage ?? '';
              if (locked === undefined && rejection && !event.error.content.length && !signal?.aborted && event.reason !== 'aborted' &&
                !/policy|refus|safety|invalid.request|content.filter/i.test(message)) {
                attempts.push(label + rejection);
                advance = true;
                break;
              }
              stop(label + (locked === undefined ? 'request rejected or unconfirmed' : 'interrupted'), event.error); return;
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
      void run().catch(() => { stop('Pi request interrupted'); });
      return output;
    },
  });
}
