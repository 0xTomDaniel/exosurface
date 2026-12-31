// shared-page#acceptance-answers-found: what a person answered in the sheet of a question of Exo's, as Exo's own search finds it, on Pi Roam's own server with
// its questions, in real turns. Only the model is scripted.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, Request, RequestInbox, type SessionId, until, uuidv7, withTicks } from "@earendil-works/pi-roam/v1";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { within } from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { SurfaceActs, SurfaceReport } from "../contract.ts";
import { mainOf, startSession, TOOLS } from "../demo/estimate.ts";
import { scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import { EarlierChat } from "../earlier-chat/contract.ts";
import { exoOf, namedAct, opened, personAt } from "./support.ts";
import { startRoam } from "./support/roam-window.ts";

/** A script for one act. `at`: how many messages the request had that got it; its answer stands behind them. */
interface Script { readonly run: string; at?: number; gave?: string }
interface Answered { readonly found: readonly { readonly entry?: number; readonly who?: string; readonly at?: string; readonly by?: string; readonly words: string; readonly question?: string }[] }

void it("shared-page#acceptance-answers-found: what a person answered in the sheet of Exo's question is found by its words and by the question's, both together, with who and when; also after a compaction and a restart, and by nobody on another surface", async () => {
  // By act: what a person answers in a sheet starts a turn too, which gets no script, and an act may come into that turn.
  const scripts = new Map<unknown, Script>();
  const model = await scriptedModel(({ messages }) => {
    const its = messages.flatMap((message) => scripts.get(message.role === "user" ? namedAct(wordsOf(message))?.["act"] : undefined) ?? []);
    for (const script of its) {
      const told = script.at === undefined ? undefined : messages.slice(script.at).find(({ role }) => role === "tool");
      if (told !== undefined) script.gave ??= wordsOf(told);
    }
    const next = its.find(({ at }) => at === undefined);
    if (next === undefined) return { say: "" };
    next.at = messages.length;
    return { run: next.run };
  }, () => ({ say: "SUMMEDUP" }));
  let server = await startRoam({ everything: true });
  try {
    const me = await personAt(server, "Ann");
    const [session, other] = [await startSession(server, me, model), await startSession(server, me, model)];
    const exo = async (on: SessionId, run: string): Promise<string> => {
      const client = await server.client(me, context), cause = randomUUID();
      await opened(client, on, "a page");
      const script: Script = { run };
      scripts.set(cause, script);
      assert.ok((await (await client.get(SurfaceActs, { session: on }, context)).request({ cause, page: "a page", text: "Please do.", ref: null }, context)).ok);
      const { exo: report } = await client.get(SurfaceReport, { session: on }, context);
      await until(report, ({ working, causes }) => !working && causes.some((one) => one.cause === cause && one.ended !== undefined), within("the end", context));
      assert.ok(script.gave !== undefined, "Exo ran the script of this act");
      return script.gave;
    };
    const entries = async () => {
      const client = await server.client(me, context);
      const { main } = await (await client.get(EarlierChat, { session }, context)).shown({}, context);
      const read = withTicks(await client.get(AgentConversation, { session, conversation: main }, context), "read");
      return (await read?.entries({ limit: 100 }, context))?.items as { readonly id: number; readonly kind: string }[];
    };
    const client = await server.client(me, context);
    const inbox = await client.get(RequestInbox, {}, context);
    /** Exo asks this in a script, and Ann answers it in its sheet. */
    const asks = async (question: string, text: string) => {
      await exo(session, `return await tools.pi__things__workspace__ask({ question: ${JSON.stringify(question.split(" "))}.join(" ") });`);
      const [asked] = (await inbox.actionablePage({ limit: 1 }, context)).rows;
      assert.ok(asked);
      await withTicks(await client.get(Request, { request: asked.request }, context), "respond")?.answer({ answer: { text } }, context);
      return asked;
    };
    const asked = await asks("Which harbour do we sail from?", "Quirinale quay");
    // Of what a script gave a tool Pi Roam keeps 200 letters: here it is cut inside a quote's own two.
    const long = `Which "cabin" ${"x".repeat(200 - 3 - '{"question":"Which \\"cabin\\" '.length - 1)}" LATEWORD?`;
    await asks(long, "Upper deck");
    for (let n = 0; (await entries()).filter(({ kind }) => kind === "pi.things.reply").length < 2; n++) { assert.ok(n < 500); await new Promise((done) => setTimeout(done, 20)); }

    const search = async (on: SessionId, words: string) => {
      const told = await exo(on, `return "OUT" + JSON.stringify((await tools.${TOOLS}__search({ words: ${JSON.stringify(words)} })).said) + "END";`);
      const [, out = "null"] = /OUT(.*)END/s.exec(told) ?? [];
      try { return JSON.parse(out) as Answered; } catch { return JSON.parse(JSON.parse(`"${out}"`) as string) as Answered; }
    };
    const look = async () => {
      const { found } = await search(session, "Quirinale");
      assert.deepEqual(found.map(({ who, question, words, by }) => [who, question, words, by]), [[me.name, "Which harbour do we sail from?", "Quirinale quay", undefined]]);
      for (const words of ["harbour", "quay harbour"]) assert.deepEqual((await search(session, words)).found, found, words);
      assert.match(found[0]?.at ?? "", /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d{4}-\d\d-\d\d \d\d:\d\d [+-]\d\d:\d\d$/);
      const [cabin] = (await search(session, "cabin")).found;
      assert.deepEqual([cabin?.words, cabin?.question?.slice(0, 16), cabin?.question?.at(-1)], ["Upper deck", 'Which "cabin" xx', "…"]);
      assert.deepEqual((await search(session, "LATEWORD")).found, [], "what is not kept is not found");
      assert.deepEqual((await search(other, "Quirinale")).found, []);
      return found;
    };
    const told = await look();
    const whoAnswered = async (on: SessionId) => (await (await server.client(exoOf(on), context)).get(SurfaceActs, { session: on }, context)).whoAnswered({ requests: [asked.request] }, context);
    const [own] = await whoAnswered(session);
    assert.equal(own?.who, me.name);
    assert.deepEqual(await whoAnswered(other), [null], "a request of another session");
    const its = await (await server.client(exoOf(session), context)).get(SurfaceActs, { session }, context);
    assert.deepEqual(await its.whoAnswered({ requests: ["01a2c37a-0000-7000-8000-000000000000" as typeof asked.request, asked.request] }, context), [null, own], "one that is gone beside one that is there");
    await assert.rejects((await client.get(SurfaceActs, { session }, context)).whoAnswered({ requests: [asked.request] }, context), /only the session's Exo/);
    await client.root(async (ctx) => {
      const main = await mainOf(session, ctx);
      const { view } = withTicks(main, "read") ?? {};
      assert.ok(view);
      const name = randomUUID();
      await withTicks(main, "send")?.submit({ parts: [`${name} ${"plan ".repeat(25_000)}`], whenBusy: "followUp", requestId: uuidv7() }, ctx);
      await until(view, (now) => { const live = (now as ConversationView | null)?.docs["pi.live"]; return live !== undefined && live["run"] === undefined && model.requests.some(({ messages }) => messages.some((message) => wordsOf(message).includes(name))); }, within("the turn", ctx));
      await withTicks(main, "configure")?.compact({}, ctx);
    }, context);
    assert.deepEqual(await look(), told, "after a compaction");
    server = await server.restart(context);
    assert.deepEqual(await look(), told, "after a restart");
  } finally { try { await server.close(context); } finally { await model.close(); } }
});
