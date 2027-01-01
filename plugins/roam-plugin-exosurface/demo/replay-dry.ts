// A made-up provider for dry runs of demo/replay: a server on loopback in the form the door asks (OpenAI's Responses), whose answers are
// scripted, and the models.json that names it. Nothing of it costs a request to a real model.
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod/v4";

const Asked = z.looseObject({ input: z.array(z.looseObject({ type: z.string().optional(), role: z.string().optional() })), tools: z.array(z.looseObject({ name: z.string().optional() })).default([]) });
export interface DryRequest {
  /** All of the talk, as it arrived. */
  readonly talk: string;
  /** What came last: since the model's own last item, without the view of the surface. */
  readonly news: string;
  /** What each call so far gave back, oldest first. */
  readonly given: readonly string[];
  readonly tools: readonly string[];
}
/** What the model does: a tool of its own with what it takes, or without one its last words, none when empty. */
export type DryAnswer = { readonly calls: string; readonly args: object } | { readonly say: string };

const inPieces = (input: string): readonly string[] => input.match(/[^]{1,40}/g) ?? [];

/** `answer` is asked for each request, which is answered after `ms`. `models`: the file for `--models`; the model is `dry/m`. */
export async function dryModel(answer: (request: DryRequest) => DryAnswer, ms = 0) {
  const folder = await mkdtemp(join(tmpdir(), "replay-dry-"));
  let count = 0;
  const server = createServer((incoming, response) => {
    const chunks: Buffer[] = [];
    incoming.on("data", (chunk: Buffer) => chunks.push(chunk)).on("end", () => void (async () => {
      const body = Buffer.concat(chunks).toString("utf8");
      const { input, tools } = Asked.parse(JSON.parse(body));
      await sleep(ms);
      const own = input.findLastIndex(({ type, role }) => type === "function_call" || type === "reasoning" || role === "assistant");
      const given = answer({ talk: body, news: JSON.stringify(input.slice(own + 1)), given: input.flatMap((item) => (item.type === "function_call_output" ? [JSON.stringify(item["output"])] : [])), tools: tools.flatMap(({ name }) => name ?? []) });
      count++;
      const id = String(count);
      const item = "calls" in given
        ? { type: "function_call", id: `fc_${id}`, call_id: `call_${id}`, name: given.calls, arguments: JSON.stringify(given.args), status: "completed" }
        : { type: "message", id: `msg_${id}`, role: "assistant", status: "completed", content: [{ type: "output_text", text: given.say, annotations: [] }] };
      const usage = { input_tokens: 1_000 * count, output_tokens: 10, total_tokens: 1_000 * count + 10, input_tokens_details: { cached_tokens: 900 * (count - 1) } };
      const events = [
        { type: "response.created", response: { id: `resp_${id}`, model: "m" } }, { type: "response.output_item.added", output_index: 0, item: { ...item, ...("calls" in given && { arguments: "" }) } },
        ...("calls" in given ? inPieces(JSON.stringify(given.args)).map((delta) => ({ type: "response.function_call_arguments.delta", output_index: 0, delta })) : []),
        { type: "response.output_item.done", output_index: 0, item }, { type: "response.completed", response: { id: `resp_${id}`, model: "m", status: "completed", usage } },
      ];
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""));
    })());
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const models = join(folder, "models.json");
  await writeFile(models, JSON.stringify({ providers: { dry: { baseUrl: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`, apiKey: "none", models: [{ id: "m", name: "Dry", api: "openai-responses", reasoning: false, input: ["text"], contextWindow: 200_000, maxTokens: 8_000 }] } } }));
  return { models, folder, close: async () => { server.close(); server.closeAllConnections(); await rm(folder, { recursive: true, force: true }); } };
}
