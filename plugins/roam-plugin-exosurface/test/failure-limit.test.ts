// roam-page-turns#acceptance-failure-limit and -limit-untimed: how often a provider that refuses is asked, counted by the
// requests the scripted model received in one turn of Exo's, on Pi Roam's offline test server with the plugin's own worker.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { PagePerson, TestServer } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../contract.ts";
import { startSession } from "../demo/estimate.ts";
import { follow } from "../demo/report-follower.ts";
import { asleep } from "../demo/saved-surface.ts";
import { type Refusal, type Script, type ScriptedModel, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import { clientOf, personAt, startServer } from "./support.ts";

let server: TestServer;
let ann: PagePerson;
let model: ScriptedModel;
let script: Script = () => ({ say: "" });
before(async () => {
  model = await scriptedModel((request) => script(request));
  server = await startServer();
  ann = await personAt(server, "Ann");
});
after(async () => {
  try { await server.close(context); } finally { await model.close(); }
});

/** A session with a surface that Ann has open. `ask`: has Exo asked there while the model answers by `answers`, waits for the turn's end, and tells how often a model was asked in it. */
async function surface() {
  const session = await startSession(server, ann, model);
  await clientOf(server, ann, session); // Her page has the surface.
  const report = await follow(server, ann, session);
  const acts = await (await server.client(ann, context)).get(SurfaceActs, { session }, context);
  const ask = async (answers: Script): Promise<number> => {
    script = answers;
    const from = model.requests.length;
    const cause = randomUUID();
    assert.deepEqual(await acts.request({ cause, page: "a page", text: "What is the total?", ref: null }, context), { ok: true });
    await report.hears("the end of the request", ({ causes }) => causes.some((one) => one.cause === cause && one.ended !== undefined));
    return model.requests.length - from;
  };
  return { session, ask };
}

const blocked = (why: string, last: string) => ({ status: 503, refuse: `auth_unavailable: no auth available (providers=codex, model=scripted${why}; last upstream error: ${last})`, error: { type: "server_error", code: "internal_server_error" } });
const USED_UP = "usage_limit_reached: The usage limit has been reached";
const usedUp = (seconds: number): Refusal => ({ status: 429, refuse: "The usage limit has been reached", error: { type: "usage_limit_reached", plan_type: "plus", resets_at: Math.floor(Date.now() / 1_000) + seconds, resets_in_seconds: seconds } });
const LIMIT = blocked("; blocked: quota cooldown (2), other (1)", USED_UP);
const DOWN = blocked("", "upstream connect error or disconnect/reset before headers");
const TOO_MANY: Refusal = { status: 429, refuse: "Rate limit reached for requests", error: { code: "rate_limit_exceeded" } };
/** The first request of a turn and Pi's three more. */
const TRIED = 4;

for (const [name, refusal] of [
  ["a proxy whose every key is at its limit", () => LIMIT],
  ["a proxy that names no keys", () => blocked("", USED_UP)],
  ["a proxy whose last key lacks the model while the others cool down", () => blocked("; blocked: quota cooldown (2)", "model_not_found: The model does not exist")],
  ["a proxy that says when", () => ({ status: 429, refuse: "All credentials for model scripted are cooling down (last upstream error: usage_limit_reached)", error: { code: "model_cooldown", last_upstream_error: USED_UP, model: "scripted", reset_seconds: 5_400, reset_time: "1h30m0s" } })],
  ["a provider that says when", () => usedUp(7_200)],
] as const satisfies readonly (readonly [string, () => Refusal])[])
  void it(`asks once at a limit that lasts: ${name}`, async () => {
    const { ask } = await surface();
    assert.equal(await ask(refusal), 1);
  });

void it("asks on at a limit that ends within moments", async () => {
  const { ask } = await surface();
  assert.equal(await ask(() => usedUp(5)), TRIED);
});

void it("asks on at a passing fault after a limit ended the turn before, on the same worker and on one that started since", async () => {
  const { session, ask } = await surface();
  assert.equal(await ask(() => LIMIT), 1);
  assert.equal(await ask(() => TOO_MANY), TRIED, "the same worker");
  assert.equal(await ask(() => LIMIT), 1);
  await asleep(server, session);
  assert.equal(await ask(() => DOWN), TRIED, "another worker");
  assert.equal(await ask(() => LIMIT), 1);
});

void it("asks each helper's model as its own fault wants, when they fail at the same moment", async () => {
  const { ask } = await surface();
  const faults: Readonly<Record<string, Refusal>> = { "FAULT-A": LIMIT, "FAULT-B": DOWN, "FAULT-C": LIMIT, "FAULT-D": DOWN };
  const names = Object.keys(faults);
  const asked = new Map(names.map((name) => [name, 0]));
  const all = Promise.withResolvers<undefined>();
  await ask(async ({ messages }) => {
    const last = messages.at(-1);
    if (last?.role !== "user") return { say: "" };
    const name = names.find((one) => wordsOf(last).includes(one));
    const fault = name === undefined ? undefined : faults[name];
    if (name === undefined || fault === undefined)
      return { run: `return await Promise.allSettled(${JSON.stringify(names)}.map((name) => tools.pi__subagents__tools__spawn({ name: name.toLowerCase(), task: name, once: true })));` };
    asked.set(name, (asked.get(name) ?? 0) + 1);
    if ([...asked.values()].every((times) => times > 0)) all.resolve(undefined);
    await all.promise;
    return fault;
  });
  assert.deepEqual(Object.fromEntries(asked), { "FAULT-A": 1, "FAULT-B": TRIED, "FAULT-C": 1, "FAULT-D": TRIED });
});
