// A real model behind a door on loopback, for demo/replay. Pi Roam knows only the door: the key is read here, by the command that
// stands in pi's models.json, goes out with each request and is written nowhere. The door counts every request that goes out, in
// one file kept over all runs, and lets none out past the limits or once the server has said no.
//
// It checks both ways against a short list of what is allowed (`Allowed`), and the first thing that is not on it ends the run:
// a request that offers another tool, or another namespace to code mode's scripts, goes nowhere; an answer that calls another does not
// come back, so nothing of it runs. The second check reads the script as it is written: it does not see a name a script puts together
// itself, or takes from a list of all tools. What really holds is the first, and what the Pi Roam that asks is started without.
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { agentTool } from "@earendil-works/pi-roam/v1";
import { z } from "zod/v4";
import { SurfaceToolsKind } from "../contract.ts";
import { DIRECT } from "../direct-tools.ts";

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
/** When what a call is given came, in milliseconds from the request on. All null: it came at once with its end. */
interface Arrival {
  readonly name: string;
  readonly pieces: number;
  readonly first: number | null;
  /** When the first of its `blocks` was there whole. */
  readonly block: number | null;
  readonly last: number | null;
}
/** One request as it went out and what the server gave back. */
interface Exchange {
  readonly request: unknown;
  /** When it went out and when the whole answer was there, milliseconds since the epoch. */
  readonly began: number;
  readonly ended: number;
  readonly status: number;
  /** The items of the answer: words, calls, reasoning. */
  readonly output: readonly unknown[];
  /** When the input of each call came, in the order of the calls. */
  readonly calls: readonly Arrival[];
  /** The model that answered, by the server's word. */
  readonly model: string | undefined;
  /** The tokens it cost, as the server counts them. */
  readonly usage: unknown;
}
export interface Door {
  readonly baseUrl: string;
  /** The model as Pi Roam is to list it. */
  readonly model: Readonly<Record<string, unknown>>;
  /** What went out since the last `ask`. */
  readonly exchanges: readonly Exchange[];
  /** Whether a request is on its way. */
  readonly busy: boolean;
  /** Why nothing goes out any more; undefined while it does. */
  readonly stopped: string | undefined;
  /** Another ask of a person's, in the case `name`: throws when it would be one too many. */
  ask(name: string): void;
  /** The counts of this ticket so far, over all runs. */
  counts(): { readonly asks: number; readonly requests: number };
  close(): Promise<void>;
}

/** What a model may be offered, and which of that it may call. A name stands for itself and all that begins with it and `__`. */
export interface Allowed {
  /** The tools of a request itself. */
  readonly tools: readonly string[];
  /** What code mode lists for its scripts. */
  readonly offered: readonly string[];
  readonly called: readonly string[];
}
/**
 * What Exo is offered in demo/replay. Only the first is Exo's own, and only that may be called. The rest are Pi Roam's own parts that it
 * does not run without, or that a surface's Exo has: settings, sessions, places and helpers. None reads a file or starts a program by
 * itself; one that sets up a model provider could, for an Admin, so no call to it comes back.
 */
export const EXOS: Allowed = {
  tools: ["codemode", ...DIRECT.map((tool) => agentTool(SurfaceToolsKind.name, tool))],
  offered: ["exosurface__surfaces__tools", "pi__harness__codemode", "pi__harness__places", "pi__providers__model_provider", "pi__sessions__defaults", "pi__sessions__session", "pi__subagents__tools", "pi__things__workspace"],
  called: ["exosurface__surfaces__tools"],
};
/** What a demo without direct tools allows (without-direct.ts): a request that offers one goes nowhere. */
export const byScriptsAlone = (allowed: Allowed): Allowed => ({ ...allowed, tools: ["codemode"] });
/** The same with the made-up outside (replay-outside.ts), and with helpers, which get it too. */
export const EXOS_OUTSIDE: Allowed = { tools: EXOS.tools, offered: [...EXOS.offered, "outside"], called: [...EXOS.called, "outside", "pi__subagents__tools"] };
const jsonOf = (text: string): unknown => { try { return JSON.parse(text); } catch { return undefined; } };
const isOf = (names: readonly string[]) => (name: string) => names.some((one) => name === one || name.startsWith(`${one}__`));

const Texts = z.union([z.string(), z.array(z.looseObject({ text: z.string().optional() }))]);
const Tools = z.array(z.looseObject({ type: z.string(), name: z.string().optional() }));
const Asked = z.looseObject({
  instructions: z.string().nullish(),
  tools: Tools.optional(),
  input: z.array(z.looseObject({ type: z.string().default("message"), role: z.string().optional(), content: Texts.optional(), tools: Tools.optional() })),
});
/**
 * What may stand in a talk. Pi Roam puts tools into the talk itself where a model's entry says that it takes them there, so the two
 * that hold tools are read as `tools` is; what is not here may hold some too, and the door would not see them.
 */
const TALK = ["message", "reasoning", "function_call", "function_call_output", "tool_search_call"];
const HOLDS_TOOLS = ["additional_tools", "tool_search_output"];
/** The first thing `body` offers that is not allowed; also when it does not say what scripts can call. */
function notOffered(body: string, { tools, offered }: Allowed): string | undefined {
  const read = Asked.safeParse(jsonOf(body));
  if (!read.success) return "what the door cannot read";
  const asked = read.data;
  const holders = asked.input.filter(({ type }) => HOLDS_TOOLS.includes(type));
  const unknown = asked.input.find(({ type }) => !TALK.includes(type) && !HOLDS_TOOLS.includes(type));
  if (unknown !== undefined) return `an item the door does not know, ${unknown.type}`;
  const empty = holders.find((one) => one.tools === undefined);
  if (empty !== undefined) return `${empty.type} with no tools the door can read`;
  const given = [asked.tools ?? [], ...holders.map((one) => one.tools ?? [])].flat();
  const direct = given.map(({ type, name }) => name ?? type).find((name) => !tools.includes(name));
  if (direct !== undefined) return direct;
  const told = [asked.instructions ?? "", ...asked.input.filter(({ role }) => role === "developer" || role === "system").flatMap(({ content = "" }) => (typeof content === "string" ? [content] : content.map(({ text = "" }) => text)))].join("\n");
  const sections = [...told.matchAll(/<codemode>\n(.*?)\n<\/codemode>/gs)].map(([, section = ""]) => section);
  if (given.length > 0 && sections.length === 0) return "tools with no list of what scripts can call";
  // As pi-codemode writes them: a line a namespace, a heading a tool that is declared there, and one line of the others.
  const names = sections.flatMap((section) => [
    ...[...section.matchAll(/^- ([^\s:]+)/gm), ...section.matchAll(/^### `([^`]+)`/gm)].map(([, name = ""]) => name),
    ...[...section.matchAll(/^Tools scripts can call: (.*)$/gm)].flatMap(([, all = ""]) => all.split(", ")),
    ...(section.match(/\b[a-z][\w-]*?__\w+/g) ?? []),
  ]);
  return names.find((name) => !isOf(offered)(name));
}
const Script = z.looseObject({ code: z.string() });
const Called = z.looseObject({ type: z.string(), name: z.string().optional(), arguments: z.string().optional() });
/** The first thing the finished items of an answer call that is not allowed, as far as it is written there. */
function notCalled(output: readonly unknown[], { tools, called }: Allowed): string | undefined {
  for (const item of output) {
    const { type, name = type, arguments: given = "" } = Called.parse(item);
    if (type === "message" || type === "reasoning") continue;
    if (type !== "function_call" || !tools.includes(name)) return name;
    // One of Exo's own, called without a script: what it is given is words for the surface, not code.
    if (name !== "codemode") continue;
    const code = Script.safeParse(jsonOf(given)).data?.code ?? given;
    const names = [
      ...[...code.matchAll(/(?<![\w$])tools\s*(?:\?\.|\.)\s*([\w$]+)/g), ...code.matchAll(/(?<![\w$])tools\s*(?:\?\.)?\s*\[\s*["'`]([^"'`]*)["'`]\s*\]/g)].map(([, one = ""]) => one),
      // Pi Roam's own and those of MCP servers begin so, wherever they stand.
      ...(code.match(/(?<![\w$])(?:pi|mcp)__\w+/g) ?? []),
    ];
    const foreign = names.find((one) => !isOf(called)(one));
    if (foreign !== undefined) return foreign;
  }
  return undefined;
}

/** `named`: PROVIDER/MODEL of the models.json at `models`. */
export async function doorTo(named: string, models: string, limits: Limits, allowed: Allowed): Promise<Door> {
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
    const foreign = notOffered(body, allowed);
    return foreign === undefined ? undefined : `the model would be offered ${foreign}`;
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
    const began = Date.now();
    let status = 0;
    try {
      const answer = await fetch(`${baseUrl}/responses`, { method: "POST", body, headers: { "content-type": "application/json", accept: "text/event-stream", authorization: `Bearer ${key}` } });
      ({ status } = answer);
      if (!answer.ok) {
        await answer.body?.cancel();
        refuse(response, `the server answered ${String(status)}`);
        return;
      }
      // Whole before any of it goes on, so that a call that is not allowed never comes back.
      const { text, calls } = await arriving(answer, began);
      const { output, usage, failed, model: answered } = read(text);
      // A limit may also be told inside an answer that began well.
      if (failed !== undefined) { stopped ??= `the server broke off: ${failed}`; status = /rate|limit|quota/i.test(failed) ? 429 : 500; }
      exchanges.push({ request: JSON.parse(body) as unknown, began, ended: Date.now(), status, model: answered, output, calls, usage });
      const foreign = notCalled(output, allowed);
      if (foreign !== undefined) { refuse(response, `the model called ${foreign}`); return; }
      response.writeHead(200, { "content-type": answer.headers.get("content-type") ?? "text/event-stream" });
      response.end(text);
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
    get busy() { return under > 0; },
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

const Piece = z.looseObject({ type: z.string(), output_index: z.number().optional(), delta: z.unknown().optional(), item: z.looseObject({ type: z.string(), name: z.string().optional() }).optional() });
/** All of an answer, and when the pieces of its calls' input came. */
async function arriving(answer: Response, began: number): Promise<{ text: string; calls: readonly Arrival[] }> {
  const decoder = new TextDecoder(), calls = new Map<number, Arrival>(), given = new Map<number, string>();
  let text = "", read = 0;
  const take = () => {
    for (let end = text.indexOf("\n", read); end >= 0; end = text.indexOf("\n", read)) {
      const line = text.slice(read, end);
      read = end + 1;
      if (!line.startsWith("data: {")) continue;
      const { type, output_index: at = 0, delta, item } = Piece.parse(JSON.parse(line.slice("data: ".length)));
      if (item?.type === "function_call" && !calls.has(at)) calls.set(at, { name: item.name ?? "", pieces: 0, first: null, block: null, last: null });
      const call = calls.get(at);
      if (type !== "response.function_call_arguments.delta" || typeof delta !== "string" || call === undefined) continue;
      const now = Date.now() - began, input = (given.get(at) ?? "") + delta;
      given.set(at, input);
      calls.set(at, { ...call, pieces: call.pieces + 1, first: call.first ?? now, block: call.block ?? (hasBlock(input) ? now : null), last: now });
    }
  };
  for await (const chunk of answer.body ?? []) {
    text += decoder.decode(chunk, { stream: true });
    take();
  }
  text += decoder.decode();
  take();
  return { text, calls: [...calls.values()] };
}
/** Whether the first of `blocks` stands whole in the beginning of a call's input. */
function hasBlock(input: string): boolean {
  let depth = 0, name = "", from = -1;
  for (let at = 0; at < input.length; at++) {
    const letter = input.charAt(at);
    if (from >= 0) {
      if (letter === "\\") at++;
      else if (letter === '"') {
        if (depth === 1) name = input.slice(from, at);
        from = -1;
      }
    } else if (letter === '"') from = at + 1;
    else if (letter === "{" || letter === "[") depth++;
    else if (letter === "}" || letter === "]") {
      depth--;
      if (letter === "}" && depth === 2 && name === "blocks") return true;
    }
  }
  return false;
}

const Event = z.looseObject({ type: z.string(), item: z.unknown().optional(), message: z.string().optional(), response: z.looseObject({ model: z.string().optional(), usage: z.unknown().optional(), error: z.looseObject({ code: z.string().nullish(), message: z.string().nullish() }).nullish() }).optional() });
/** The finished items of an answer's stream, what it cost, and why it broke off. */
function read(stream: string): { output: unknown[]; usage: unknown; failed: string | undefined; model: string | undefined } {
  const output: unknown[] = [];
  let usage: unknown, failed: string | undefined, model: string | undefined;
  for (const line of stream.split("\n")) {
    if (!line.startsWith("data: {")) continue;
    const { type, item, message, response } = Event.parse(JSON.parse(line.slice("data: ".length)));
    if (type === "response.output_item.done") output.push(item);
    usage = response?.usage ?? usage;
    model = response?.model ?? model;
    if (type === "error" || type === "response.failed") failed = [response?.error?.code, response?.error?.message ?? message].filter(Boolean).join(": ") || type;
  }
  return { output, usage, failed, model };
}
