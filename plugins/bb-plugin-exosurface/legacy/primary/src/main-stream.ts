import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { createAssistantMessageEventStream, getSupportedThinkingLevels, type Api, type AssistantMessage, type Model } from '@earendil-works/pi-ai';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { closest } from './closest-model.ts';
import type { Main } from './main-settings.ts';

// Pi can discard usage when translating HTTP errors. Only accept a machine-only
// admission rejection at the matching status. Prose, usage, output and unknown
// fields can contradict it; never infer non-execution from provider wording.
const admission = z.strictObject({
  type: z.literal('error').optional(), request_id: z.string().optional(),
  error: z.strictObject({ type: z.string(), code: z.string().optional(), message: z.string().optional() }),
});
async function rejectedBeforeExecution(response: Response, api: string) {
  if (![401, 429, 503].includes(response.status) || !/^application\/json(?:;|$)/i.test(response.headers.get('content-type') ?? '')) return '';
  const body: unknown = await response.clone().json().catch(() => null);
  const parsed = admission.safeParse(body);
  if (!parsed.success) return undefined;
  const { type, code, message } = parsed.data.error;
  if (message) return '';
  // RFC 9110 15.5.2: 401 means the request was not applied for lack of credentials.
  if (response.status === 401 && type === 'authentication_error' && !code) return 'credentials unavailable';
  // https://platform.claude.com/docs/en/api/errors : the enforced spend cap
  // pauses access. A generic 429 or overload alone does not establish that.
  if (api === 'anthropic-messages') return response.status === 429 && type === 'rate_limit_error' &&
    code === 'enforced_spend_limit_reached' ? 'limited' : '';
  if (api !== 'openai-responses' && api !== 'openai-completions') return '';
  // https://developers.openai.com/api/docs/guides/rate-limits : for streaming
  // requests these HTTP errors are pre-stream admission decisions. The specific
  // codes identify traffic throttling, a closed billing gate or capacity denial,
  // not a gateway timeout or an error event inside an accepted stream.
  if (response.status === 503 && type === 'service_unavailable_error' && code === 'server_is_overloaded') return 'unavailable';
  if (response.status !== 429 || !code) return '';
  if (type === 'rate_limit_error' && ['rate_limit_exceeded', 'slow_down'].includes(code)) return 'limited';
  if (type === 'insufficient_quota' && ['credit_balance_exhausted', 'project_spend_limit_exceeded', 'organization_spend_limit_exceeded'].includes(code)) return 'limited';
  return '';
}

// Accept only complete, known Pi wire encodings. No extra routing, sampling,
// budget or template fields may compete with the controls checked below.
const common = {
  model: z.string(), stream: z.literal(true), tools: z.array(z.unknown()).optional(),
  tool_choice: z.string().optional(), temperature: z.number().optional(),
};
const openai = {
  ...common, store: z.literal(false).optional(), prompt_cache_key: z.string().optional(),
  prompt_cache_retention: z.string().optional(),
};
const responses = z.strictObject({
  ...openai, input: z.array(z.unknown()), instructions: z.string().optional(),
  prompt_cache_options: z.strictObject({ mode: z.literal('explicit').optional(), ttl: z.string().optional() }).optional(),
  max_output_tokens: z.number().optional(),
  reasoning: z.strictObject({ effort: z.string(), summary: z.string().optional() }).optional(),
  include: z.array(z.string()).optional(), parallel_tool_calls: z.boolean().optional(),
  text: z.strictObject({ verbosity: z.string() }).optional(), service_tier: z.string().optional(),
});
const chat = z.strictObject({
  ...openai, messages: z.array(z.unknown()), stream_options: z.strictObject({ include_usage: z.boolean() }).optional(),
  max_tokens: z.number().optional(), max_completion_tokens: z.number().optional(), reasoning_effort: z.string().optional(),
  enable_thinking: z.boolean().optional(), chat_template_args: z.strictObject({ enable_thinking: z.boolean() }).optional(),
});
const effort = z.strictObject({ effort: z.string() });
const managedEffort = z.strictObject({ role: z.literal('system'), content: z.tuple([]), output_config: effort });
const messages = z.strictObject({
  ...common, messages: z.array(z.unknown()), system: z.array(z.unknown()).optional(), betas: z.array(z.string()).optional(),
  max_tokens: z.number(), output_config: effort.optional(),
  thinking: z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('disabled') }),
    z.strictObject({ type: z.literal('enabled'), budget_tokens: z.number(), display: z.string().optional() }),
    z.strictObject({ type: z.literal('adaptive'), display: z.string().optional(),
      block_binding: z.strictObject({ prefix_mismatch_behavior: z.literal('drop_block') }).optional() }),
  ]).optional(),
});
const configurationUpdate = z.strictObject({ type: z.literal('configuration_update'), reasoning: effort });
const isUpdate = (item: unknown) => !!item && typeof item === 'object' && 'type' in item && item.type === 'configuration_update';
function confirmsChoice(payload: unknown, api: string, reasoning: boolean, compat: unknown, main: Main) {
  const enabled = main.thinking !== 'off';
  const expected = enabled ? main.thinking : 'none';
  if (api === 'openai-responses' || api === 'openai-codex-responses') {
    const p = responses.safeParse(payload).data;
    if (p?.model !== main.model) return false;
    // Pi's managed Responses encoding (GPT-6) fixes the request-level effort; the last configuration_update sets this request.
    const update = p.input.filter(isUpdate).at(-1);
    if (update !== undefined) {
      return !!compat && typeof compat === 'object' && 'supportsMidConvoEffort' in compat && compat.supportsMidConvoEffort === true &&
        configurationUpdate.safeParse(update).data?.reasoning.effort === expected;
    }
    return (p.reasoning?.effort ?? (!reasoning ? 'none' : undefined)) === expected;
  }
  if (api === 'openai-completions') {
    const p = chat.safeParse(payload).data;
    if (p?.model !== main.model) return false;
    const format = compat && typeof compat === 'object' && 'thinkingFormat' in compat ? compat.thinkingFormat : 'openai';
    if (format === 'baseten') {
      if (p.chat_template_args?.enable_thinking !== enabled || p.enable_thinking !== undefined) return false;
    } else if (format === 'qwen') {
      if (p.enable_thinking !== enabled || p.chat_template_args !== undefined) return false;
    } else if (format !== 'openai' || p.enable_thinking !== undefined || p.chat_template_args !== undefined) return false;
    // Boolean-only adapters cannot distinguish medium from high.
    return p.reasoning_effort === expected || (!enabled && !p.reasoning_effort && (!reasoning || format !== 'openai'));
  }
  if (api !== 'anthropic-messages') return false;
  const p = messages.safeParse(payload).data;
  if (p?.model !== main.model) return false;
  if (p.thinking?.type === 'adaptive') {
    // Pi's managed Messages encoding fixes the prefix at low (Pi 1.4+). The trailing
    // system block, not historical levels or that prefix, sets this request.
    if (compat && typeof compat === 'object' && 'supportsMidConvoEffort' in compat && compat.supportsMidConvoEffort === true) {
      return p.output_config?.effort === 'low' && managedEffort.safeParse(p.messages.at(-1)).data?.output_config.effort === main.thinking;
    }
    return p.output_config?.effort === main.thinking && !p.thinking.block_binding;
  }
  if (p.output_config) return false;
  if (!enabled) return p.thinking?.type === 'disabled' || (!reasoning && !p.thinking);
  if (p.thinking?.type !== 'enabled' || main.thinking === 'off' || main.thinking === 'xhigh' || main.thinking === 'max') return false;
  // Pi 1.1 reserves 1024 answer tokens. Never accept a clipped legacy budget.
  const tokens = { minimal: 1024, low: 2048, medium: 8192, high: 16384 }[main.thinking];
  return p.thinking.budget_tokens === tokens && p.max_tokens >= tokens + 1024;
}

/** A listed model's capabilities under the chosen ID, as Pi's own custom-ID fallback copies them (model-resolver.js). */
function borrow(from: Model<Api>, id: string): Model<Api> {
  const copy = { ...structuredClone(from), id, name: id };
  // Server-side fallback names other models: a substitution, never a capability.
  if (copy.compat && 'allowedFallbackModels' in copy.compat) delete copy.compat.allowedFallbackModels;
  return copy;
}

// Pi owns both the agent loop and the physical requests. Never resubmit a prompt,
// create a second user message or retry a tool continuation on a different route.
export function registerMain(pi: ExtensionAPI, main: Main) {
  const model = { id: main.model, name: main.model, reasoning: true, input: ['text','image'] as ('text'|'image')[],
    thinkingLevelMap: { xhigh: 'xhigh', max: 'max' }, contextWindow: 128000, maxTokens: 8192,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
  const providers = main.route.map(entry => 'pi_provider' in entry ? entry.pi_provider :
    'exo-main-api-' + createHash('sha256').update(entry.name).digest('hex').slice(0, 24));
  /** The vendor's models: the closest in Pi's own catalog, then any the installation registered with Pi under that
   *  vendor beside it. A registered copy of a catalog model may lack its capabilities, so the catalog's stands. */
  const vendorModels = (registry: ExtensionContext['modelRegistry']) => [...(main.listed ? [main.listed] : []),
    ...registry.getAll().filter(m => m.provider === main.vendor && !m.provider.startsWith('exo-main') && !main.vendorIds.includes(m.id))];
  /** The listed model a Pi provider's request is built from: its own exact one, else its closest of the chosen vendor. */
  const listedBy = (provider: string, registry: ExtensionContext['modelRegistry']) => {
    const exact = registry.find(provider, main.model);
    if (exact || !main.vendor) return exact;
    const vendor = new Set([...main.vendorIds, ...vendorModels(registry).map(m => m.id)]);
    return closest(main.model, registry.getAll().filter(m => m.provider === provider && (provider === main.vendor || vendor.has(m.id))));
  };
  let ctx: ExtensionContext | undefined;
  let locked: number | undefined;
  let stopped = false;
  let attempts: string[] = [];
  pi.on('session_start', (_event, context) => {
    ctx = context;
    // Report the served model's window, so Pi compacts where it would on that model: the smallest the route's Pi models know.
    // A named API whose vendor Pi does not know takes the Pi catalog's windows for the model ID, whatever API it speaks.
    const registry = context.modelRegistry;
    const catalog = registry.getAll().filter(m => m.id === main.model && !m.provider.startsWith('exo-main'));
    const borrowed = new Map<string, string[]>();
    const windows = main.route.flatMap((entry, index) => {
      const provider = providers[index];
      if (!provider) return [];
      const known = 'api' in entry ? closest(main.model, vendorModels(registry)) : listedBy(provider, registry);
      if (known && known.id !== main.model) borrowed.set(known.id, [...borrowed.get(known.id) ?? [], entry.name]);
      if ('api' in entry) {
        // Borrow only the listed model's capabilities, never its endpoint or auth. Its thinking encoding belongs to its own
        // API; an OpenAI-compatible endpoint need not take OpenAI's own request extras (compat).
        const from = known && borrow(known, main.model);
        const physical = { ...model, ...(from && { maxTokens: from.maxTokens, contextWindow: from.contextWindow }),
          ...(from?.api === entry.api && { reasoning: from.reasoning, thinkingLevelMap: from.thinkingLevelMap }),
          ...(from?.api === entry.api && entry.api === 'anthropic-messages' && { compat: from.compat }) };
        pi.registerProvider(provider, { api: entry.api, baseUrl: entry.base_url, apiKey: '$' + entry.api_key_env, models: [physical] });
        if (!known) return catalog.map(m => m.contextWindow);
      }
      return known ? [known.contextWindow] : [];
    });
    context.ui.setStatus('exo-model', [...borrowed].map(([from, names]) =>
      'Pi does not list ' + main.model + ' for ' + names.join(', ') + '; using the capabilities of ' + from).join('; ') || undefined);
    if (windows.length) pi.registerProvider('exo-main', { ...dispatch, models: [{ ...model, contextWindow: Math.min(...windows) }] });
  });
  pi.on('agent_settled', () => { locked = undefined; stopped = false; attempts = []; });
  pi.on('cache_warming_decision', () => ({ action: 'stop' as const }));
  const dispatch: Parameters<ExtensionAPI['registerProvider']>[1] = {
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
          const listed = 'api' in entry ? registry.find(provider, main.model) : listedBy(provider, registry);
          const physical = listed && listed.id !== main.model ? borrow(listed, main.model) : listed;
          const label = entry.name + ': ';
          active = label;
          // Pi merges both sampling layers last. When either supplies effort,
          // the wire field no longer proves that the adapter supports it.
          const support = physical?.compat && 'supportsReasoningEffort' in physical.compat
            ? physical.compat.supportsReasoningEffort : undefined;
          const sampled = Object.hasOwn(physical?.samplingParams ?? {}, 'reasoning_effort') ||
            Object.hasOwn(physical?.samplingParamsByThinkingLevel?.[main.thinking] ?? {}, 'reasoning_effort');
          if (physical?.provider !== provider || physical.id !== main.model ||
            (physical.api === 'openai-completions' && (sampled ? support !== true : support === false && main.thinking !== 'off')) ||
            !['openai-responses','openai-codex-responses','openai-completions','anthropic-messages'].includes(physical.api) || !getSupportedThinkingLevels(physical).includes(main.thinking) ||
            ('api' in entry && (physical.api !== entry.api || physical.baseUrl !== entry.base_url))) {
            stop(label + 'Pi cannot confirm ' + main.model + ' at ' + main.thinking); return;
          }
          if (signal?.aborted) { stop(label + 'cancelled'); return; }
          // No credential means no request has been dispatched to this provider.
          if (('api_key_env' in entry && !process.env[entry.api_key_env]) || !registry.hasConfiguredAuth(physical)) {
            attempts.push(label + 'credentials unavailable');
            continue;
          }
          let rejection = '';
          let sent = false;
          const { api, baseUrl, reasoning } = physical;
          const compat = structuredClone(physical.compat);
          const outcome = { uncertain: false, mismatch: false, confirmed: false };
          // Capture the HTTP result, not an error string which could quote arbitrary provider text.
          // Refuse redirects and opaque retries. Timeouts and lost responses do not prove non-execution.
          const request: typeof fetch = async (input, init) => {
            if (!outcome.confirmed) { outcome.mismatch = true; throw Error('Pi did not confirm the request'); }
            if (sent) { rejection = ''; throw Error('Duplicate request blocked'); }
            sent = true;
            try {
              const response = await fetch(input, { ...init, redirect: 'error' });
              const reason = await rejectedBeforeExecution(response, api);
              outcome.uncertain = response.ok || response.status >= 500 || reason === undefined;
              rejection = reason ?? '';
              return response;
            } catch (error) {
              outcome.uncertain = true;
              const cause = error instanceof Error ? error.cause : undefined;
              // DNS resolution failed or the TCP connection was refused before sending HTTP.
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
              // A provider can encode thinking anywhere, including nested messages.
              // Compare the entire Pi request and send only our detached snapshot.
              outcome.mismatch = true;
              const before: unknown = structuredClone(payload);
              const replacement = await options?.onPayload?.(payload, model);
              const final = replacement === undefined ? payload : replacement;
              if (model.provider !== provider || model.id !== main.model || model.api !== api || model.baseUrl !== baseUrl ||
                !isDeepStrictEqual(compat, model.compat) || !confirmsChoice(before, api, reasoning, compat, main) || !isDeepStrictEqual(before, final)) throw Error('Pi request settings changed');
              outcome.confirmed = true;
              outcome.mismatch = false;
              return before;
            },
          });
          let advance = false;
          for await (const event of events) {
            if (outcome.mismatch || !outcome.confirmed) { stop(label + 'Pi cannot confirm ' + main.model + ' at ' + main.thinking); return; }
            if (event.type === 'error') {
              const { usage, content } = event.error;
              if (locked === undefined && rejection && !content.length && !signal?.aborted && event.reason !== 'aborted' &&
                !event.error.responseId && !event.error.deferred && !event.error.rawStopReason &&
                !usage.reasoning && !usage.cacheWrite1h && usage.cost.total === 0 && usage.totalTokens === 0 && usage.input === 0 && usage.output === 0 && usage.cacheRead === 0 && usage.cacheWrite === 0) {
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
  };
  pi.registerProvider('exo-main', dispatch);
}
