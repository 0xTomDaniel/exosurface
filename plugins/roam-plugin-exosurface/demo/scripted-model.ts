// A model server on loopback whose answers are scripted: it speaks the OpenAI chat-completions stream, so a real session
// worker reaches it through its own request code, and it keeps every request body exactly as it arrived.
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { isView } from "./view.ts";

export interface ModelMessage {
  readonly role: string;
  readonly content?: unknown;
}
export interface ModelRequest {
  readonly model?: string;
  /** How much it is to think; nothing said when that is off. */
  readonly reasoning_effort?: string;
  /** What the thread holds, as it arrived, without the view. */
  readonly messages: readonly ModelMessage[];
  /** The view of the surface, made for this request alone, that was its last message (../view-now.ts); none in a session without one. */
  readonly view?: string;
  readonly tools?: readonly unknown[];
}
/** What the script answers: closing words, a script for Roam's code mode to run, calls of tools it is offered itself, a refusal of the request, or that the model is away for now. */
export type Answer = ({ readonly say: string } | { readonly run: string } | { readonly calls: readonly { readonly tool: string; readonly args: object }[] } | { readonly refuse: string; /** 400 when left out. */ readonly status?: number } | { readonly away: string }) & {
  /** How many tokens the model server says the request and its answer took; nothing said when left out. */
  readonly used?: number;
};
/** The first part of an answer, a thinking summary or words of its own, and the rest once that is there. */
export type InParts = ({ readonly thinks: string } | { readonly writes: string }) & { readonly rest: Promise<Answer | InParts> };
/** What the model answers to a request; a promise keeps the request open until it settles. */
export type Script = (request: ModelRequest) => Answer | InParts | Promise<Answer | InParts>;
export interface ScriptedModel {
  readonly baseUrl: string;
  /** Every request that offered tools, a session's turn, oldest first. */
  readonly requests: readonly ModelRequest[];
  /** The ids of the models it says it offers, to who asks for them. */
  offered: readonly string[];
  /** How many of them were given up by who asked, before the answer. */
  givenUp(): number;
  /** From now on every answer waits, so Exo is at work, until the returned function is called. */
  hold(): () => void;
  close(): Promise<void>;
}

/** The words of a message, whichever way its content is written. */
export function wordsOf({ content }: ModelMessage): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((part: { text?: unknown }) => (typeof part.text === "string" ? part.text : "")).join("");
}

/** `aside` answers a request that offers no tools: one beside a session's turns. */
export async function scriptedModel(answer: Script, aside: Script = () => ({ say: "Estimate" })): Promise<ScriptedModel> {
  const requests: ModelRequest[] = [];
  let calls = 0, givenUp = 0;
  let free = Promise.resolve();
  const server = createServer((incoming, response) => {
    if (incoming.method === "GET") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ object: "list", data: scripted.offered.map((id) => ({ id, object: "model" })) }));
      return;
    }
    const chunks: Buffer[] = [];
    incoming.on("data", (chunk: Buffer) => chunks.push(chunk));
    incoming.on("end", () => {
      // A plain question of the plugin's own may come in another form, without messages.
      const arrived: ModelRequest = { messages: [], ...(JSON.parse(Buffer.concat(chunks).toString("utf8")) as Partial<ModelRequest>) };
      const last = arrived.messages.at(-1);
      const view = last?.role === "user" ? wordsOf(last) : "";
      const request = isView(view) ? { ...arrived, messages: arrived.messages.slice(0, -1), view } : arrived;
      const turn = (request.tools?.length ?? 0) > 0;
      if (turn) requests.push(request);
      response.on("close", () => { if (turn && !response.writableEnded) givenUp += 1; });
      void free.then(() => {
        void respond(request, turn, response);
      });
    });
  });
  const respond = async (request: ModelRequest, turn: boolean, response: ServerResponse) => {
    let given = await (turn ? answer : aside)(request);
    calls += 1;
    const chunk = (choice: object, used?: number) =>
      `data: ${JSON.stringify({ id: `answer_${String(calls)}`, object: "chat.completion.chunk", created: 0, model: "scripted", choices: [{ index: 0, ...choice }], ...(used === undefined ? {} : { usage: { prompt_tokens: used - 1, completion_tokens: 1, total_tokens: used } }) })}\n\n`;
    while ("rest" in given) {
      if (!response.headersSent) response.writeHead(200, { "content-type": "text/event-stream" });
      response.write(chunk({ delta: { role: "assistant", ...("thinks" in given ? { reasoning_content: given.thinks } : { content: given.writes }) }, finish_reason: null }));
      given = await given.rest;
    }
    if ("refuse" in given || "away" in given) {
      response.writeHead("refuse" in given ? given.status ?? 400 : 503, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: { message: "refuse" in given ? given.refuse : given.away } }));
      return;
    }
    const delta =
      "say" in given
        ? { role: "assistant", content: given.say }
        : {
            role: "assistant",
            tool_calls: ("run" in given ? [{ tool: "codemode", args: { code: given.run } }] : given.calls).map(({ tool, args }, index) => ({
              index,
              id: `call_${String(calls)}${index === 0 ? "" : `_${String(index)}`}`,
              type: "function",
              function: { name: tool, arguments: JSON.stringify(args) },
            })),
          };
    if (!response.headersSent) response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(
      chunk({ delta, finish_reason: null }) +
        chunk({ delta: {}, finish_reason: "say" in given ? "stop" : "tool_calls" }, given.used) +
        "data: [DONE]\n\n",
    );
  };
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const scripted: ScriptedModel = {
    offered: [],
    baseUrl: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/v1`,
    requests,
    givenUp: () => givenUp,
    hold: () => {
      const { promise, resolve } = Promise.withResolvers<undefined>();
      free = free.then(() => promise);
      return () => {
        resolve(undefined);
      };
    },
    close: () =>
      new Promise((resolve) => {
        server.close(() => {
          resolve();
        });
        server.closeAllConnections();
      }),
  };
  return scripted;
}
