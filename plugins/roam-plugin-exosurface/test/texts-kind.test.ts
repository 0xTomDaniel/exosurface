// The kind that serves the surfaces' texts is no one's: Pi Roam shows it to nobody, and no role reaches a text by it.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type KindName, ManagedThingsList, PI_WORKSPACE, type PiRoamPrincipal, ThingKindsView, ThingsList, until, Workspace } from "@earendil-works/pi-roam/v1";
import { owner, person, type TestServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { SurfaceToolsKind } from "../contract.ts";
import { SurfaceTextsKind, SurfaceWords } from "../document-contract.ts";
import { nameOf } from "../surface-text.ts";
import { clientOf, newSurface, personAt, startServer } from "./support.ts";

let server: TestServer;
before(async () => {
  server = await startServer();
});
after(() => server.close(context));

function there<T>(given: T | undefined): T {
  assert.ok(given !== undefined);
  return given;
}
const ROLES = ["viewer", "participant", "editor", "admin", "owner"] as const;
for (const role of ROLES)
  void it(`rule: the kind of the surfaces' texts cannot be made, listed, found, opened or granted by the ${role}`, async () => {
    const { pi } = await thingsStore(server.host, context);
    const ann = await personAt(server, "Ann");
    const who = role === "owner" ? await owner(server, context) : await person(server, { name: role, in: [pi], role }, context);
    const surface = await newSurface(server, ann);
    assert.ok((await (await clientOf(server, ann, surface)).act({ do: "insert", ref: "b1", type: "text", value: { as: "plain" }, words: { "": "private" }, parent: null, before: null })).ok);
    const host = await server.client(who, context);
    const { name, contract } = SurfaceTextsKind;
    const thing = nameOf({ session: surface, ref: "b1", slot: "" }) as never;

    const { kinds } = await host.get(ThingKindsView, {}, context);
    const view = (await until(kinds, (all) => name in all, within("the kinds", context)))[name];
    assert.deepEqual([view?.make, view?.ticks, view?.roles], [null, [], []]);

    const workspace = await host.get(Workspace, { workspace: PI_WORKSPACE }, context);
    assert.ok(!(await until(there(workspace.makes), () => true, within("what may be made", context))).includes(name));
    await assert.rejects(async () => workspace.makeThing?.({ kind: name, name: "x", input: {} }, context) ?? Promise.reject(new Error("not granted")));
    await assert.rejects(async () => workspace.setRole?.({ party: { kind: "person", person: ann.person }, role: "admin", thing }, context) ?? Promise.reject(new Error("not granted")));

    for (const List of [ThingsList, ManagedThingsList]) {
      const { list } = await host.get(List, { workspace: surface, kind: "" as KindName, from: "" }, context);
      const listed = (await until(list, () => true, within("the list", context))).rows.map((row) => row.kind);
      assert.deepEqual([listed.includes(SurfaceToolsKind.name), listed.includes(name)], [true, false]);
    }
    for (const id of [thing, `${name}:${String(thing)}` as never, name as never])
      await assert.rejects(host.get(contract, { workspace: pi, thing: id }, context));
  });

for (const [name, shared] of [["unshared", false], ["shared", true]] as const)
  void it(`rule: the words of a surface, its session ${name}, are read by exactly those whom Pi Roam lets read the session's transcript`, async () => {
    const { pi } = await thingsStore(server.host, context);
    const ann = await personAt(server, "Ann");
    const surface = await newSurface(server, ann, { shared });
    assert.ok((await (await clientOf(server, ann, surface)).act({ do: "insert", ref: "b1", type: "text", value: { as: "plain" }, words: { "": "private" }, parent: null, before: null })).ok);
    const outcome = async (use: () => Promise<unknown>) => use().then(() => "read", (error: unknown) => (String(error).includes("no access") ? "no access" : String(error)));
    const both = async (who: PiRoamPrincipal) => {
      const host = await server.client(who, context);
      return [
        await outcome(async () => (await host.get(SurfaceWords, { session: surface, ref: "b1", slot: "" }, context)).wordsOpen({}, context)),
        await outcome(async () => (await host.get(AgentConversation, { session: surface, conversation: "1" as never }, context)).view?.value),
      ];
    };
    const reads = ["read", "read"];
    const refused = ["no access", "no access"];
    assert.deepEqual({
      maker: await both(ann),
      owner: await both(await owner(server, context)),
      "admin of Pi": await both(await person(server, { name: "Ada", in: [pi], role: "admin" }, context)),
      "editor of Pi": await both(await personAt(server, "Bob")),
      stranger: await both(await person(server, { name: "Sam" }, context)),
    }, { maker: reads, owner: reads, "admin of Pi": reads, "editor of Pi": shared ? reads : refused, stranger: refused });
  });
