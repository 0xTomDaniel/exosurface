// A fake model at the network boundary, for Pi calls that load no extension (the surface namer): an HTTP server speaking
// the two wire formats Pi's built-in `openai` (Responses API) and `anthropic` (Messages API) providers use. A Pi agent
// folder's models.json points those providers' baseUrl here (agentDir()). Every request is recorded; the answer is the
// test's `reply` (a string), or the HTTP status of `fail`. While `hold` is set (true, or a test of the request's body that
// holds), a request is recorded but answered only on release(), so a test acts while the call is in flight without a timed
// wait. On the Messages wire, `toolUse` answers the next request with that one tool call instead of words.
import { createServer, type Server } from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

const requestBody = z.strictObject({
  model: z.string(), reasoning: z.strictObject({ effort: z.string(), summary: z.string().optional() }),
  input: z.array(z.unknown()), stream: z.boolean(), prompt_cache_key: z.string().optional(),
  store: z.boolean().optional(), max_output_tokens: z.number().optional(),
  tools: z.array(z.unknown()).optional(), include: z.array(z.string()).optional(),
});

const chatBody = z.strictObject({
  model: z.string(), messages: z.array(z.unknown()), stream: z.boolean(),
  stream_options: z.strictObject({ include_usage: z.boolean() }).optional(),
  tools: z.array(z.unknown()).optional(), store: z.boolean().optional(),
  max_completion_tokens: z.number().optional(), max_tokens: z.number().optional(),
  enable_thinking: z.boolean().optional(), reasoning_effort: z.string().optional(),
  chat_template_args: z.strictObject({ enable_thinking: z.boolean() }).optional(),
});
const messagesBody = z.strictObject({
  model: z.string(), stream: z.literal(true), messages: z.array(z.unknown()), max_tokens: z.number(),
  system: z.array(z.unknown()).optional(), tools: z.array(z.unknown()).optional(), betas: z.array(z.string()).optional(),
  thinking: z.strictObject({ type: z.string(), display: z.string().optional(), budget_tokens: z.number().optional(),
    block_binding: z.strictObject({ prefix_mismatch_behavior: z.string() }).optional() }),
  output_config: z.strictObject({ effort: z.string() }).optional(),
});
const mainBody = z.union([requestBody, chatBody, messagesBody]);
export function mainModelHttp() {
  return fakeModelHttp(raw => mainBody.parse(JSON.parse(raw)));
}

export type ModelRequest<Body> = { path: string; authorization?: string | undefined; body: Body };
// The existing namer recorder captures either wire format verbatim. Main routing
// validates the pinned Responses API shape before recording or answering it.
export async function fakeModelHttp<Body extends { model: string }>(parse: (raw: string) => Body) {
  const requests: ModelRequest<Body>[] = [];
  const state: { reply: string; fail?: number; hold?: boolean | ((body: Body) => boolean); toolUse?: { name: string; input: object } | undefined; partial?: boolean; failure?: string; failureType?: string; failureCode?: string; usage?: { input_tokens: number; output_tokens: number }; disconnect?: boolean; toolThenLimit?: boolean; inputTokens?: number } = { reply: 'Fake name' };
  const held: (() => void)[] = [];
  const server: Server = createServer((req, res) => {
    let raw = '';
    req.on('data', c => { raw += c; });
    req.on('end', () => {
      const body = parse(raw);
      requests.push({ path: req.url ?? '', authorization: req.headers.authorization ?? req.headers['x-api-key']?.toString(), body });
      if (state.disconnect) { res.destroy(); return; }
      const answer = () => {
      if (state.fail) {
        res.writeHead(state.fail, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { type: state.failureType, code: state.failureCode, message: state.failure }, usage: state.usage, request_id: 'secret-marker' }));
        return;
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const text = state.reply;
      const sse = (event: string, data: object) => res.write(`event: ${event}\ndata: ${JSON.stringify({ type: event, ...data })}\n\n`);
      if ((req.url ?? '').includes('/chat/completions')) {
        const chunk = { id: 'chatcmpl-test', model: body.model, object: 'chat.completion.chunk', created: 1 };
        res.write('data: ' + JSON.stringify({ ...chunk, choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: null }] }) + '\n\n');
        res.write('data: ' + JSON.stringify({ ...chunk, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n');
      } else if ((req.url ?? '').includes('/messages')) {
        sse('message_start', { message: { id: 'msg_fake', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, usage: { input_tokens: state.inputTokens ?? 10, output_tokens: 0 } } });
        const call = state.toolUse; state.toolUse = undefined;
        if (call) {
          sse('content_block_start', { index: 0, content_block: { type: 'tool_use', id: 'toolu_fake', name: call.name, input: {} } });
          sse('content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(call.input) } });
        } else {
          sse('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
          sse('content_block_delta', { index: 0, delta: { type: 'text_delta', text } });
        }
        sse('content_block_stop', { index: 0 });
        sse('message_delta', { delta: { stop_reason: call ? 'tool_use' : 'end_turn' }, usage: { output_tokens: 3 } });
        sse('message_stop', {});
      } else {
        if (state.toolThenLimit) {
          const { model } = body;
          const item = { id: 'fc_read', type: 'function_call', name: 'read_exosurface', call_id: 'call_read', arguments: '{}', status: 'completed' };
          sse('response.created', { response: { id: 'resp_read', status: 'in_progress', model, output: [] } });
          sse('response.output_item.added', { output_index: 0, item: { ...item, status: 'in_progress', arguments: '' } });
          sse('response.function_call_arguments.delta', { output_index: 0, item_id: item.id, delta: '{}' });
          sse('response.output_item.done', { output_index: 0, item });
          sse('response.completed', { response: { id: 'resp_read', status: 'completed', model, output: [item] } });
          state.toolThenLimit = false; state.fail = 429; state.failureType = 'rate_limit_error'; state.failureCode = 'rate_limit_exceeded';
          res.end(); return;
        }
        const item = { id: 'msg_fake', type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text, annotations: [] }] };
        sse('response.created', { response: { id: 'resp_fake', status: 'in_progress', model: body.model, output: [] } });
        sse('response.output_item.added', { output_index: 0, item: { ...item, status: 'in_progress', content: [] } });
        sse('response.content_part.added', { output_index: 0, item_id: 'msg_fake', content_index: 0, part: { type: 'output_text', text: '', annotations: [] } });
        sse('response.output_text.delta', { output_index: 0, item_id: 'msg_fake', content_index: 0, delta: text });
        if (state.partial) { res.end(); return; }
        sse('response.output_text.done', { output_index: 0, item_id: 'msg_fake', content_index: 0, text });
        sse('response.content_part.done', { output_index: 0, item_id: 'msg_fake', content_index: 0, part: item.content[0] });
        sse('response.output_item.done', { output_index: 0, item });
        sse('response.completed', { response: { id: 'resp_fake', status: 'completed', model: body.model, output: [item], usage: { input_tokens: state.inputTokens ?? 10, output_tokens: 3, total_tokens: (state.inputTokens ?? 10) + 3, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } } } });
      }
      res.end();
      };
      if (state.hold === true || (typeof state.hold === 'function' && state.hold(body))) held.push(answer); else answer();
    });
  });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  server.unref(); // never what keeps a test process alive
  const port = (server.address() as { port: number }).port;
  return {
    requests, state, url: 'http://127.0.0.1:' + String(port) + '/v1',
    /** Answers every held request with the current `reply` or `fail`, and stops holding. */
    release() { state.hold = false; for (const answer of held.splice(0)) answer(); },
    /** Writes models.json in a Pi agent folder so Pi's built-in openai and anthropic providers reach this server. */
    agentDir(dir: string) {
      mkdirSync(dir, { recursive: true });
      // The key by command, as an installed agent folder references its credentials (Pi runs `!` values in a shell).
      const at = { apiKey: '!printf fixture-not-a-secret' };
      writeFileSync(join(dir, 'models.json'), JSON.stringify({ providers: { openai: { baseUrl: `http://127.0.0.1:${port}/v1`, ...at }, anthropic: { baseUrl: `http://127.0.0.1:${port}`, ...at } } }));
    },
    close: () => new Promise<void>(ok => { server.closeAllConnections(); server.close(() => ok()); }),
  };
}
