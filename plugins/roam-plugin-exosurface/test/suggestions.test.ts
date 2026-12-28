// shared-page#acceptance-person-wins: what the server tells of Exo's values that stand beside a person's, through the surface's
// own calls on Pi Roam's offline test server. Which ones stand is the live document's to say, and is tested there.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, until } from "@earendil-works/pi-roam/v1";
import { type TestServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceDocument } from "../document-contract.ts";
import { insert, plain } from "./every-kind.ts";
import { clientOf, exoOf, newSurface, personAt, startServer } from "./support.ts";

let server: TestServer;
before(async () => {
  server = await startServer();
});
after(() => server.close(context));

const time = (value: string) => ({ do: "value", ref: "museum", field: "value", value }) as const;
const besides = (value: string, at: number) => ({ ref: "museum", field: "value", value: { time: value }, at });
type Client = Awaited<ReturnType<typeof clientOf>>;
const tells = ({ live }: Client, ...suggestions: readonly ReturnType<typeof besides>[]) =>
  until(live, (now) => JSON.stringify(now.suggestions) === JSON.stringify(suggestions), within(JSON.stringify(suggestions), context));
const timeNow = async (client: Client) => (await client.read()).blocks.find(({ ref }) => ref === "museum")?.value["value"];

/** A surface with a time on it, at revision 1. */
async function withTime(name: string) {
  const [ann, bob] = [await personAt(server, `Ann ${name}`), await personAt(server, `Bob ${name}`)];
  const session = await newSurface(server, ann);
  const [hers, his, exos] = [await clientOf(server, ann, session), await clientOf(server, bob, session), await clientOf(server, exoOf(session), session)];
  assert.ok((await hers.act(insert("museum", { type: "input", text: true, value: { holds: "time", value: "09:00" } }, { "": "Museum" }))).ok);
  await Promise.all([hers, his, exos].map(({ live }) => until(live, ({ revision }) => revision === 1, within("the time", context))));
  return { ann, bob, session, hers, his, exos };
}
/** Ann sets 10:15, and Exo, which has seen only what was before, 09:30: refused. */
async function annFirst({ session, hers }: Pick<Awaited<ReturnType<typeof withTime>>, "session" | "hers">, value = "09:30") {
  const held = await (await server.client(exoOf(session), context)).get(SurfaceDocument, { session }, context);
  if ((await timeNow(hers)) !== "10:15") assert.ok((await hers.act(time("10:15"))).ok);
  const told = await held.operate({ id: `exo ${value}`, seen: 1, round: 7, edits: [time(value)] }, context);
  held.release();
  return told;
}
const roleOf = async (who: Awaited<ReturnType<typeof personAt>>, session: SessionId, role: "viewer", party: { readonly kind: "agent"; readonly session: SessionId } | null = null) => {
  const things = await thingsStore(server.host, context);
  const by = { kind: "person", person: who.person } as const;
  await things.setRole({ workspace: session, party: party ?? by, role, source: by, by }, context);
};

void it("rule, roam-page-turns#acceptance-stale: Exo's late value stands beside the person's for everybody, a page opened anew too, until one of them lets it go", async () => {
  const surface = await withTime("late");
  const { bob, session, hers, his, exos } = surface;
  const told = await annFirst(surface);
  assert.deepEqual([told.ok, !told.ok && told.code], [false, "changed"]);
  await Promise.all([tells(hers, besides("09:30", 2)), tells(his, besides("09:30", 2))]);
  assert.equal(await timeNow(his), "10:15");
  const anew = await clientOf(server, bob, session, context, "a newer page");
  assert.deepEqual(anew.live.value.suggestions, [besides("09:30", 2)]);

  const it = { ref: "museum", field: "value", value: { time: "09:30" } };
  assert.equal(((await his.letGo(it)) as { code?: string }).code, "elsewhere", "his older page");
  assert.equal(((await exos.letGo(it)) as { code?: string }).code, "invalid", "Exo");
  await annFirst(surface, "09:45");
  await tells(hers, besides("09:45", 2));
  assert.deepEqual(await hers.letGo(it), { ok: true });
  await tells(hers, besides("09:45", 2)); // She let go what she saw, not the one that came meanwhile.
  assert.deepEqual(await anew.letGo({ ...it, value: { time: "09:45" } }), { ok: true });
  await Promise.all([tells(hers), tells(anew)]);
  assert.deepEqual([await timeNow(hers), (await hers.read()).revision], ["10:15", 2], "nothing on the surface changed");
});

void it("rule: a person who began before Exo's change has theirs in, and Exo's beside it; taken by Use, it is the value and stands beside nothing", async () => {
  const { hers, his, exos } = await withTime("began");
  assert.ok((await exos.act(time("09:30"))).ok);
  await until(hers.live, ({ revision }) => revision === 2, within("Exo's time", context));
  assert.ok((await hers.act({ ...time("10:15"), seen: 1 })).ok);
  await tells(his, besides("09:30", 3));
  assert.equal(await timeNow(his), "10:15");
  assert.ok((await his.act(time("09:30"))).ok);
  await tells(hers);
  assert.equal(await timeNow(hers), "09:30");
});

void it("rule: who may only read is told of it and lets none go", async () => {
  const surface = await withTime("reads");
  await annFirst(surface);
  await roleOf(surface.bob, surface.session, "viewer");
  await until(surface.his.live, ({ mayEdit }) => mayEdit === false, within("Bob a reader", context));
  await tells(surface.his, besides("09:30", 2));
  assert.equal(((await surface.his.letGo({ ref: "museum", field: "value", value: { time: "09:30" } })) as { code?: string }).code, "denied");
  await tells(surface.hers, besides("09:30", 2));
});

void it("rule: Exo and a person who may only read are refused for that alone, told nothing of what stands there, and leave no suggestion", async () => {
  const surface = await withTime("no right");
  const { ann, bob, session, hers, his, exos } = surface;
  assert.ok((await hers.act(time("10:15"))).ok);
  await roleOf(ann, session, "viewer", { kind: "agent", session });
  await roleOf(bob, session, "viewer");
  await Promise.all([his, exos].map(({ live }) => until(live, ({ mayEdit }) => mayEdit === false, within("only readers", context))));
  const denied = { ok: false, code: "denied", say: "You do not have the right to do this on this surface. Nothing was changed.", revision: 2 };
  assert.deepEqual(await annFirst(surface), denied);
  assert.deepEqual(await his.act({ do: "value", ref: "nowhere", field: "value", value: "09:45" }), denied);
  assert.ok((await hers.act(insert("last", plain, { "": "Later" }))).ok);
  await until(hers.live, ({ revision }) => revision === 3, within("what came after", context));
  assert.deepEqual([hers.live.value.suggestions, await timeNow(hers)], [[], "10:15"]);
});

void it("rule: a restart of the server keeps the person's value, and no suggestion", async () => {
  const surface = await withTime("restart");
  await annFirst(surface);
  await tells(surface.hers, besides("09:30", 2));
  server = await server.restart(context);
  const again = await clientOf(server, surface.ann, surface.session);
  assert.deepEqual([await timeNow(again), again.live.value.suggestions], ["10:15", []]);
});
