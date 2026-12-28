// All that Exo did for one act, through the surface's server methods on Pi Roam's offline test server: Exo's own tools in real
// turns, with only the model scripted. How a response is made of rounds is the document module's (live-before.test.ts).
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { SurfaceDocument } from "../document-contract.ts";
import { saturday } from "../demo/surface-responses.ts";
import { clientOf } from "./support.ts";

let day: Awaited<ReturnType<typeof saturday>>;
before(async () => {
  day = await saturday();
  await day.both();
});
after(() => day.close());

type Words = { readonly words: Readonly<Record<string, string>> } | null;
interface Did {
  readonly cause: string;
  readonly blocks: readonly { readonly ref: string; readonly before: Words; readonly after: Words }[];
}
const short = ({ cause, blocks }: Did) => [cause, ...blocks.map(({ ref, before: was, after: is }) => `${ref}: ${was?.words[""] ?? "-"} > ${is?.words[""] ?? "-"}`)];
const documentOf = async (session: SessionId) => (await day.server().client(day.ann, context)).get(SurfaceDocument, { session }, context);

void it("shared-page#acceptance-two-responses, -response-again, -reverse-after-marks: a round for two comments is told as two responses, each is found again from its line under later rounds, and goes back whole without the other", async () => {
  const document = await documentOf(day.session);
  const about = async (ref: string) => {
    const told = await document.responses({ ref }, context);
    assert.ok(told.ok);
    return told.responses;
  };
  const later = ["later", "museum: Museum at nine > Museum at ten", "tram: - > Tram 28 to the castle"];
  const tickets = ["tickets", "walk: Walk home by the river > Taxi home", "shop: Buy tickets at the shop > -"];
  const latest = await document.round(context);
  assert.ok(latest.ok);
  assert.equal(latest.rounds.length, 1);
  assert.deepEqual(latest.responses?.map(({ kind, name, on, gone, thread }) => [kind, name, on, gone, thread]), [["comment", "Ann", "lunch", false, "t-later"], ["comment", "Bob", "dinner", false, "t-tickets"]]);
  assert.deepEqual(latest.responses.map(short), [later, tickets]);

  await day.ask("castle", "castle");
  const ann = await clientOf(day.server(), day.ann, day.session, context, "the page she takes back from");
  const now = await document.round(context);
  assert.ok(now.ok);
  assert.deepEqual([now.blocks.map(({ ref }) => ref), now.responses], [["castle"], undefined], "one cause is told as before");
  assert.deepEqual([(await about("lunch")).map(short), (await about("dinner")).map(short), await about("museum")], [[later], [tickets], []]);
  const back = async (ref: string) => {
    const [one] = await about(ref);
    assert.ok(one);
    return ann.act({ do: "undo", rounds: one.rounds, refs: one.blocks.map((block) => block.ref), cause: one.cause });
  };
  const words = async () => (await ann.read()).blocks.map((block) => block.words[""]);
  const taken = await back("lunch");
  assert.ok(taken.ok, taken.ok ? "" : taken.say);
  assert.deepEqual(await words(), ["Museum at nine", "Lunch at one", "Castle, open until six", "Dinner at eight", "Taxi home"]);
  assert.deepEqual([await about("lunch"), (await about("dinner")).map(short)], [[], [tickets]]);

  await (await (await ann.text("walk")).typist()).type("A ");
  const refused = await back("dinner");
  assert.match(refused.ok ? "taken" : refused.say, /walk was changed since/);
  assert.equal((await words()).includes("Buy tickets at the shop"), false, "all or none");
  assert.ok((await ann.act({ do: "remove", ref: "dinner" })).ok);
  assert.deepEqual((await about("dinner")).map(({ on, gone }) => [on, gone]), [[null, true]], "found from a line that is gone");
});

void it("rule: a request that was written as a line is found from that line, also once Exo removed it", async () => {
  await day.request();
  const told = await (await documentOf(day.session)).responses({ ref: "asked" }, context);
  assert.ok(told.ok);
  assert.deepEqual(told.responses.map((one) => [one.kind, one.on, one.gone, ...short(one)]), [["request", null, true, "price", "price: - > The museum is $12", "asked: Exo, add the price of the museum > -"]]);
});
