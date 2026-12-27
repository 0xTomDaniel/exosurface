// A model server on loopback whose answers are scripted: it speaks the OpenAI chat-completions stream, so a real session
// worker reaches it through its own request code, and it keeps every request body exactly as it arrived.
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export interface ModelMessage {
  readonly role: string;
  readonly content?: unknown;
}
export interface ModelRequest {
  readonly messages: readonly ModelMessage[];
  readonly tools?: readonly unknown[];
}
/** What the script answers: closing words, or a script for Roam's code mode to run. */
export type Answer = { readonly say: string } | { readonly run: string };
export interface ScriptedModel {
  readonly baseUrl: string;
  /** Every request that offered tools, a session's turn, oldest first. */
  readonly requests: readonly ModelRequest[];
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

export async function scriptedModel(answer: (request: ModelRequest) => Answer): Promise<ScriptedModel> {
  const requests: ModelRequest[] = [];
  let calls = 0;
  let free = Promise.resolve();
  const server = createServer((incoming, response) => {
    const chunks: Buffer[] = [];
    incoming.on("data", (chunk: Buffer) => chunks.push(chunk));
    incoming.on("end", () => {
      const request = JSON.parse(Buffer.concat(chunks).toString("utf8")) as ModelRequest;
      const turn = (request.tools?.length ?? 0) > 0;
      if (turn) requests.push(request);
      void free.then(() => {
        respond(request, turn, response);
      });
    });
  });
  const respond = (request: ModelRequest, turn: boolean, response: ServerResponse) => {
    const given: Answer = turn ? answer(request) : { say: "Estimate" };
    calls += 1;
    const delta =
      "say" in given
        ? { role: "assistant", content: given.say }
        : {
            role: "assistant",
            tool_calls: [
              {
                index: 0,
                id: `call_${String(calls)}`,
                type: "function",
                function: { name: "codemode", arguments: JSON.stringify({ code: given.run }) },
              },
            ],
          };
    const chunk = (choice: object) =>
      `data: ${JSON.stringify({ id: `answer_${String(calls)}`, object: "chat.completion.chunk", created: 0, model: "scripted", choices: [{ index: 0, ...choice }] })}\n\n`;
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(
      chunk({ delta, finish_reason: null }) +
        chunk({ delta: {}, finish_reason: "say" in given ? "stop" : "tool_calls" }) +
        "data: [DONE]\n\n",
    );
  };
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    baseUrl: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/v1`,
    requests,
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
}
