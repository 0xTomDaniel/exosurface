// Asks the provider of the start model what it offers, and one model one question, before Exo adds it. The key goes to the
// address that stands in models.json and to no other: a redirect is an error, and nothing here says the key or the address.
import { homedir } from "node:os";
import { runProgram } from "@earendil-works/pi-roam/v1/server/shell-env";
import { isObject, type Json } from "./files.ts";
import { Refused } from "./refused.ts";

const LIST_MS = 15_000;
const QUESTION_MS = 60_000;
const KEY_MS = 10_000;
const KEY_BYTES = 64 * 1024;
/** The ways to ask a model that are tried, by their names in models.json: the start model's own first. `answered` reads the whole answer. */
const WAYS: Readonly<Record<string, { readonly path: string; readonly body: (model: string) => Json; readonly answered: (answer: string) => boolean }>> = {
  "openai-responses": {
    path: "/responses",
    // Told in a stream, as Pi Roam asks: some providers answer no other way.
    body: (model) => ({ model, input: [{ role: "user", content: "Say ok." }], stream: true, store: false }),
    answered: (answer) => /"type":\s*"response\.completed"/u.test(answer),
  },
  "openai-completions": {
    path: "/chat/completions",
    body: (model) => ({ model, messages: [{ role: "user", content: "Say ok." }], stream: true }),
    answered: (answer) => /"finish_reason":\s*"(?:stop|length)"/u.test(answer),
  },
};

/** The provider `entry` of models.json, to ask. Throws `Refused` where it cannot be. */
export function providerOf(entry: Json) {
  const { baseUrl } = entry;
  if (typeof baseUrl !== "string") throw new Refused("the start model's provider has no address of its own in models.json, so what it offers cannot be asked. A person can add models in Pi Roam's settings.");
  const send = async (path: string, ms: number, body?: Json): Promise<string | undefined> => {
    const headers = await headersOf(entry);
    try {
      const response = await fetch(baseUrl.replace(/\/+$/u, "") + path, {
        redirect: "error", signal: AbortSignal.timeout(ms), headers: { ...headers, ...(body && { "content-type": "application/json" }) },
        ...(body && { method: "POST", body: JSON.stringify(body) }),
      });
      return response.ok ? await response.text() : undefined;
    } catch {
      return undefined;
    }
  };
  return {
    /** The ids it offers; undefined when it does not say. */
    offered: async (): Promise<string[] | undefined> => {
      const answer = parsed(await send("/models", LIST_MS));
      const data = isObject(answer) ? answer["data"] : undefined;
      return Array.isArray(data) ? data.flatMap((one: unknown) => (isObject(one) && typeof one["id"] === "string" ? [one["id"]] : [])) : undefined;
    },
    /** The way, as models.json names it, in which `model` answers; undefined when it does in none. `first`: the start model's. */
    answersBy: async (model: string, first: string): Promise<string | undefined> => {
      if (!(first in WAYS)) throw new Refused("the start model's provider is asked in a way Exo cannot test a model by. A person can add models in Pi Roam's settings.");
      for (const way of [first, ...Object.keys(WAYS).filter((one) => one !== first)]) {
        const { path, body, answered } = WAYS[way] ?? {};
        if (path === undefined) continue;
        const answer = await send(path, QUESTION_MS, body?.(model));
        if (answer !== undefined && answered?.(answer) === true) return way;
      }
      return undefined;
    },
  };
}

function parsed(answer: string | undefined): unknown {
  try {
    return JSON.parse(answer ?? "") as unknown;
  } catch {
    return undefined;
  }
}

async function headersOf(entry: Json): Promise<Record<string, string>> {
  const given = isObject(entry["headers"]) ? Object.entries(entry["headers"]) : [];
  const headers = await Promise.all(given.map(async ([name, value]) => [name, await valueOf(value)] as const));
  const { apiKey } = entry;
  return { ...(apiKey !== undefined && { authorization: `Bearer ${await valueOf(apiKey)}` }), ...Object.fromEntries(headers) };
}

/** A value as models.json writes it: a command after "!", else words with $NAME or ${NAME} for a variable; "$$" and "$!" are the signs themselves. */
async function valueOf(written: unknown): Promise<string> {
  const unread = new Refused("the key of the start model's provider could not be read here.");
  if (typeof written !== "string") throw unread;
  if (written.startsWith("!")) {
    const failed = "exosurface: a key command failed";
    const { code, stdout } = await runProgram("/bin/sh", ["-c", written.slice(1)], {
      env: process.env, cwd: homedir(), timeoutMs: KEY_MS, maxBytes: KEY_BYTES, texts: { start: failed, long: failed, much: failed, stopped: failed },
    }).catch(() => { throw unread; });
    const value = stdout.toString("utf8").trim();
    if (code !== 0 || value === "") throw unread;
    return value;
  }
  return written.replace(/\$(?:([$!])|\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/gu, (_all, sign: string | undefined, braced: string | undefined, bare: string | undefined) => {
    if (sign !== undefined) return sign;
    // The server's own variables: those of a login shell alone, Pi Roam gives no plugin at a call.
    const value = process.env[braced ?? bare ?? ""];
    if (value === undefined || value === "") throw unread;
    return value;
  });
}
