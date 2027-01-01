// #771: a request that its person was told had failed stays so until they press Try again, whatever has changed about the Pi's models
// since. At the calls a page makes, on Pi Roam's offline test server with real session workers; only the models are scripted.
import assert from "node:assert/strict";
import { type EventEmitter, once } from "node:events";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, withTicks } from "@earendil-works/pi-roam/v1";
import type { ModelId } from "@earendil-works/pi-roam/v1/providers";
import { limited } from "../demo/limits.ts";
import { follow, words } from "../demo/report-follower.ts";
import { type Answer, wordsOf } from "../demo/scripted-model.ts";
import { SENDS, type Sent } from "./ending-server.ts";
import { eventually } from "./rounds.ts";
import { CHOSEN, SETTLES } from "./settling-server.ts";
import { pluginsWith } from "./start-server.ts";
import { providerOf } from "./support/compaction.ts";
import { modelsSetting } from "./support/naming.ts";
import { inserts, isOver, twoModels } from "./support/two-models.ts";

const NO: Answer = { refuse: "No such model." };
const said: EventEmitter = process;
const settling = () => pluginsWith({ "server.ts": "./test/settling-server.ts" });
type Roam = Awaited<ReturnType<typeof twoModels>>;

/** The model of each request and the acts whose words are in it. */
const requests = ({ model }: Roam) => model.requests.map(({ model: id, messages }) =>
  [id, [...new Set(messages.filter(({ role }) => role === "user").flatMap((message) => [...wordsOf(message).matchAll(/<surface-act>\{"act":"([^"]+)"/g)].map(([, act]) => act)))].join()].join(" "));
const setStart = async (roam: Roam) => {
  const choice = { provider: await providerOf(roam.server, "start"), model: "start" as ModelId, thinking: "off" } as const;
  await modelsSetting(roam.server, roam.tom, async (held) => { await withTicks(held, "edit")?.setStart({ choice }, context); });
};

interface Case { readonly isChosen: boolean; readonly on: string | null; readonly before?: (roam: Roam) => Promise<void>; readonly fails: Readonly<Record<string, Answer>>; readonly since?: (roam: Roam) => Promise<void>; readonly asked: readonly string[] }
/** `asked`: each request's model and acts; the words of the failed one stay in the conversation, and no request is for them alone again. */
const CASES: Readonly<Record<string, Case>> = {
  "a surface without a model, and then one is offered": {
    isChosen: false, on: null, before: async (roam) => { await roam.offers(); await roam.restart(); }, fails: {},
    since: async (roam) => { await roam.offers("other", "start"); await providerOf(roam.server, "start"); }, asked: ["other a,b", "other a,b"],
  },
  "a model that fails with no start model, and then an Admin chooses one": { isChosen: false, on: "other", fails: { other: NO }, since: setStart, asked: ["other a", "other a,b", "other a,b"] },
  "a start model that fails, and then works again": { isChosen: true, on: "start", fails: { start: NO }, asked: ["start a", "start a,b", "start a,b"] },
};
for (const [what, { isChosen, on, before, fails, since, asked }] of Object.entries(CASES))
  for (const restarts of [false, true])
    void it(`${what}${restarts ? ", and the server starts again" : ""}: what was told as failed stays failed, and the next request is asked alone`, async () => {
      const roam = await twoModels({ isChosen });
      try {
        const surface = await roam.surfaceOn(on);
        await before?.(roam);
        for (const [id, answer] of Object.entries(fails)) roam.answers[id] = [answer];
        await surface.ask("a");
        assert.deepEqual(words(await surface.ends("a")), ["failed: broke"]);
        await since?.(roam);
        if (restarts) await roam.restart();
        roam.answers[on ?? "other"] = [inserts("one")];
        await surface.ask("b");
        const ended = words(await surface.ends("b"));
        assert.deepEqual([ended, requests(roam), await surface.lines(), await surface.told()], [["done"], asked, ["one"], []]);
      } finally {
        await roam.close();
      }
    });

void it("an act that waits behind a request told as failed is asked alone, also when an Admin chooses a start model just then", async () => {
  const roam = await twoModels({ isChosen: false, folder: await settling() });
  try {
    const surface = await roam.surfaceOn("other");
    const first = Promise.withResolvers<Answer>();
    roam.answers["other"] = [first.promise, inserts("one")];
    const choice = { provider: await providerOf(roam.server, "start"), model: "start" as ModelId, thinking: "off" } as const;
    await modelsSetting(roam.server, roam.tom, async (held) => {
      await surface.ask("a");
      await eventually("the first request", () => surface.asked().length === 1);
      const sends = once(said, SENDS) as Promise<[Sent]>;
      await surface.ask("b");
      const [b] = await limited("the second act to be sent", () => sends, undefined, 30_000);
      b.goOn();
      await b.landed; // It waits in Pi Roam, behind the first.
      const report = await follow(roam.server, roam.tom, surface.session);
      first.resolve(NO);
      await report.hears("the end of a", isOver("a"));
      await withTicks(held, "edit")?.setStart({ choice }, context);
      const ended = await report.hears("the end of b", isOver("b"));
      assert.deepEqual(words(ended), ["failed: broke", "done"]);
    });
    assert.deepEqual([requests(roam), await surface.lines(), await surface.told()], [["other a", "other a,b", "other a,b"], ["one"], []]);
  } finally {
    await roam.close();
  }
});

for (const [moment, when, told, asked] of [
  [SETTLES, "before the start model is chosen", [], ["other a", "other a,b"]],
  [CHOSEN, "once it is chosen", [{ why: "failed", from: "other", to: "start" }], ["other a", "start a,b"]],
] as const)
  for (const restarts of [false, true])
    void it(`a request told as failed since Exo's worker kept dying as its turn was to go on, ${when}, is not asked again${restarts ? " as the server starts again" : " with the next one"}, and the surface says which model it stays on`, async () => {
      const roam = await twoModels({ folder: await settling() });
      // Held each time until the worker is dead, so the way back's row stays open.
      let held = 0;
      const hold = () => { held += 1; };
      try {
        const surface = await roam.surfaceOn("other");
        roam.answers["other"] = [NO];
        said.on(moment, hold);
        await surface.ask("a");
        const report = await follow(roam.server, roam.tom, surface.session);
        const isTold = () => isOver("a")(report.heard.at(-1) ?? assert.fail());
        for (let deaths = 1; !isTold(); deaths += 1) {
          await eventually(`the turn to be held for the ${String(deaths)}. time`, () => held >= deaths || isTold());
          if (isTold()) break;
          const worker = (await roam.server.workers(context))[surface.session];
          assert.ok(worker?.status === "running");
          process.kill(worker.pid, "SIGKILL");
          if (deaths === 3) await eventually("the end of a", isTold);
        }
        assert.deepEqual(words(report.heard.at(-1) ?? assert.fail()), ["failed: broke"]);
        said.off(moment, hold);
        if (restarts) await roam.restart();
        await surface.ask("b");
        const ended = words(await surface.ends("b"));
        assert.deepEqual([ended, requests(roam), await surface.told()], [["nothingToAdd"], asked, told]);
      } finally {
        said.off(moment, hold);
        await roam.close();
      }
    });
