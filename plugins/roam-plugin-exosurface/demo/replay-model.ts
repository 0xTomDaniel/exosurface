// A real model behind a door on loopback, for demo/replay. Pi Roam knows only the door: the key is read here, by the command that
// stands in pi's models.json, goes out with each request and is written nowhere. The door counts every request that goes out, in
// one file kept over all runs, and lets none out past the limits, once the server has said no, or with a tool of this machine.
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { z } from "zod/v4";

const Models = z.looseObject({
  providers: z.record(z.string(), z.looseObject({ baseUrl: z.string().optional(), apiKey: z.string().optional(), models: z.array(z.looseObject({ id: z.string(), api: z.string().optional() })).optional() })),
});
/** One line of the count file. Others may write there too, with more in a line. */
const Counted = z.looseObject({ ticket: z.string(), ask: z.string().optional() });

export interface Limits {
  readonly ticket: string;
  /** The count file, a line a request. */
  readonly file: string;
  /** The most asks of a person's and requests to the server for this ticket, and the most requests of all tickets in the file. */
  readonly asks: number;
  readonly requests: number;
  readonly all: number;
}
/** One request as it went out and what the server gave back. */
interface Exchange {
  readonly request: unknown;
  readonly status: number;
  /** The items of the answer: words, calls, reasoning. */
  readonly output: readonly unknown[];
  /** The tokens it cost, as the server counts them. */
  readonly usage: unknown;
}
export interface Door {
  readonly baseUrl: string;
  /** The model as Pi Roam is to list it. */
  readonly model: Readonly<Record<string, unknown>>;
  /** What went out since the last `ask`. */
  readonly exchanges: readonly Exchange[];
  /** Why nothing goes out any more; undefined while it does. */
  readonly stopped: string | undefined;
  /** Another ask of a person's, in the case `name`: throws when it would be one too many. */
  ask(name: string): void;
  /** The counts of this ticket so far, over all runs. */
  counts(): { readonly asks: number; readonly requests: number };
  close(): Promise<void>;
}

/** Tools that read or change the machine, as code mode lists them. None is offered (demo/replay.ts leaves them out); this makes sure. */
const OF_THE_MACHINE = /\\n- (pi__(?:tools|terminals|git|vcs|ssh|docs|files|control|ports)__\w+): /;

/** `named`: PROVIDER/MODEL of the models.json at `models`. */
export async function doorTo(named: string, models: string, limits: Limits): Promise<Door> {
  const [name = "", ...rest] = named.split("/");
  const { [name]: provider } = Models.parse(JSON.parse(readFileSync(models, "utf8"))).providers;
  const model = provider?.models?.find(({ id }) => id === rest.join("/"));
  if (provider?.baseUrl === undefined || provider.apiKey === undefined || model?.api !== "openai-responses") throw new Error(`models.json has no ${named} with an address, a key and the api openai-responses`);
  const { baseUrl, apiKey } = provider;
  // What a failed command printed may hold the key, so its error is not shown.
  const key = ((): string => {
    if (!apiKey.startsWith("!")) return apiKey;
    try { return execFileSync("sh", ["-c", apiKey.slice(1)], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { throw new Error(`the command for the key of ${name} failed`); }
  })();

  let [stopped, ask, inCase, under] = [undefined as string | undefined, "", "", 0];
  let exchanges: Exchange[] = [];
  const lines = () => {
    let text = "";
    try { text = readFileSync(limits.file, "utf8"); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
    return text.split("\n").filter((line) => line !== "").map((line) => Counted.parse(JSON.parse(line)));
  };
  const counts = () => {
    const mine = lines().filter(({ ticket }) => ticket === limits.ticket);
    return { asks: new Set(mine.flatMap((line) => line.ask ?? [])).size, requests: mine.length + under };
  };
  /** Why the next request may not go out. */
  const barred = (body: string): string | undefined => {
    if (stopped !== undefined) return stopped;
    if (ask === "") return "nobody asked";
    if (counts().requests >= limits.requests) return `the limit of ${String(limits.requests)} requests is reached`;
    if (lines().length + under >= limits.all) return `the limit of ${String(limits.all)} requests of all tickets is reached`;
    const tool = OF_THE_MACHINE.exec(body)?.[1];
    return tool === undefined ? undefined : `the model would be offered ${tool}`;
  };
  // 400: Pi Roam asks no second time.
  const refuse = (response: ServerResponse, why: string) => {
    stopped ??= why;
    response.writeHead(400, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: { message: `demo/replay: ${why}` } }));
  };
  const pass = async (incoming: IncomingMessage, response: ServerResponse) => {
    const chunks: Buffer[] = [];
    for await (const chunk of incoming) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks).toString("utf8");
    const why = incoming.method === "POST" && incoming.url === "/v1/responses" ? barred(body) : `${String(incoming.method)} ${String(incoming.url)} is no request to a model`;
    if (why !== undefined) { refuse(response, why); return; }
    under++;
    let status = 0;
    try {
      const answer = await fetch(`${baseUrl}/responses`, { method: "POST", body, headers: { "content-type": "application/json", accept: "text/event-stream", authorization: `Bearer ${key}` } });
      ({ status } = answer);
      if (!answer.ok) {
        await answer.body?.cancel();
        refuse(response, `the server answered ${String(status)}`);
        return;
      }
      response.writeHead(status, { "content-type": answer.headers.get("content-type") ?? "text/event-stream" });
      let text = "";
      const decoder = new TextDecoder();
      for await (const chunk of answer.body ?? []) {
        text += decoder.decode(chunk, { stream: true });
        response.write(chunk);
      }
      const { output, usage, failed } = read(text);
      // A limit may also be told inside an answer that began well.
      if (failed !== undefined) { stopped ??= `the server broke off: ${failed}`; status = /rate|limit|quota/i.test(failed) ? 429 : 500; }
      exchanges.push({ request: JSON.parse(body) as unknown, status, output, usage });
      response.end();
    } catch (error) {
      stopped ??= `the server could not be reached: ${error instanceof Error ? error.name : "unknown"}`;
      response.destroy();
    } finally {
      appendFileSync(limits.file, `${JSON.stringify({ time: new Date().toISOString(), ticket: limits.ticket, case: inCase, status, ask })}\n`);
      under--;
    }
  };
  const server = createServer((incoming, response) => void pass(incoming, response));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    baseUrl: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/v1`,
    model,
    get exchanges() { return exchanges; },
    get stopped() { return stopped; },
    ask: (named) => {
      if (stopped === undefined && counts().asks >= limits.asks) stopped = `the limit of ${String(limits.asks)} asks is reached`;
      if (stopped !== undefined) throw new Error(stopped);
      [ask, inCase, exchanges] = [`${new Date().toISOString()} ${named}`, named, []];
    },
    counts,
    close: () => new Promise((resolve) => { server.close(() => { resolve(); }); server.closeAllConnections(); }),
  };
}

const Event = z.looseObject({ type: z.string(), item: z.unknown().optional(), message: z.string().optional(), response: z.looseObject({ usage: z.unknown().optional(), error: z.looseObject({ code: z.string().nullish(), message: z.string().nullish() }).nullish() }).optional() });
/** The finished items of an answer's stream, what it cost, and why it broke off. */
function read(stream: string): { output: unknown[]; usage: unknown; failed: string | undefined } {
  const output: unknown[] = [];
  let usage: unknown, failed: string | undefined;
  for (const line of stream.split("\n")) {
    if (!line.startsWith("data: {")) continue;
    const { type, item, message, response } = Event.parse(JSON.parse(line.slice("data: ".length)));
    if (type === "response.output_item.done") output.push(item);
    usage = response?.usage ?? usage;
    if (type === "error" || type === "response.failed") failed = [response?.error?.code, response?.error?.message ?? message].filter(Boolean).join(": ") || type;
  }
  return { output, usage, failed };
}
