// A scripted model that keeps a turn waiting until it is told to answer: it stands in front of demo/scripted-model.ts, whose
// answers these are. A turn is named by words of the message that began it, so several surfaces can wait at once.
import { EventEmitter, once } from "node:events";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { type ModelRequest, scriptedModel, wordsOf } from "./scripted-model.ts";

export interface HeldModel {
  readonly baseUrl: string;
  /** Resolves once the turn begun with `words` waits for its answer. */
  asked(words: string): Promise<void>;
  /** Lets that turn have its closing words. */
  answer(words: string): Promise<void>;
  /** Refuses that turn's request, as a provider does one it can't take. */
  refuse(words: string): Promise<void>;
  close(): Promise<void>;
}

interface Waiting {
  readonly said: string;
  readonly body: string;
  readonly response: ServerResponse;
}

export async function heldModel(): Promise<HeldModel> {
  const model = await scriptedModel(() => ({ say: "Done." }));
  const waiting = new Set<Waiting>();
  const arrived = new EventEmitter();

  const answered = async ({ body, response }: Pick<Waiting, "body" | "response">) => {
    const given = await fetch(`${model.baseUrl}/chat/completions`, { method: "POST", body });
    response.writeHead(given.status, { "content-type": given.headers.get("content-type") ?? "" });
    response.end(await given.text());
  };
  const server = createServer((incoming, response) => {
    const chunks: Buffer[] = [];
    incoming.on("data", (chunk: Buffer) => chunks.push(chunk));
    incoming.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8");
      const { messages, tools = [] } = JSON.parse(body) as ModelRequest;
      if (tools.length === 0) {
        void answered({ body, response }); // Pi Roam's own request, as for a name: no turn
        return;
      }
      const asked = { said: wordsOf(messages.findLast(({ role }) => role === "user") ?? { role: "user" }), body, response };
      waiting.add(asked);
      response.on("close", () => waiting.delete(asked)); // answered, or the turn was stopped
      arrived.emit("turn");
    });
  });
  /** The waiting turn, taken: it is answered once. */
  const taken = async (words: string): Promise<Waiting> => {
    const turn = await turnOf(words);
    waiting.delete(turn);
    return turn;
  };
  const turnOf = async (words: string): Promise<Waiting> => {
    for (;;) {
      const found = [...waiting].find(({ said }) => said.includes(words));
      if (found !== undefined) return found;
      await once(arrived, "turn");
    }
  };
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    baseUrl: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/v1`,
    asked: async (words) => {
      await turnOf(words);
    },
    answer: async (words) => answered(await taken(words)),
    refuse: async (words) => {
      const { response } = await taken(words);
      response.writeHead(400, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: { message: "The scripted model refuses this request." } }));
    },
    close: async () => {
      const closed = new Promise((resolve) => server.close(resolve));
      server.closeAllConnections();
      await closed;
      await model.close();
    },
  };
}
