// roam-page-turns#acceptance-denied, for Exo: the role of a session's agent goes, through Pi Roam's own sessions plugin, while a
// change of Exo's is in its save. No browser and no worker: the change is held open here, where nothing else can hold it.
import assert from "node:assert/strict";
import { it } from "node:test";
import { allow, BACKGROUND_CONTEXT as context, constant, defineFacet, method, obj, Server, SessionId, str } from "@earendil-works/pi-roam/v1";
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { builtInPlugin, kindServer, pluginFacet } from "@earendil-works/pi-roam/v1/testing";
import { mayLive } from "../access.ts";
import { surfacesPlugin } from "../plugin.ts";
import { serveSurfaces } from "../surfaces.ts";
import { insert, plain } from "./every-kind.ts";

/** What happens inside the save, before its last look at the right. */
let within = (): Promise<unknown> => Promise.resolve();
const Drawing = surfacesPlugin.remote("drawing", {
  version: 1, params: { session: SessionId }, hostAddress: () => Server(), admission: obj({}), methods: { draw: method(obj({ ref: str() }), str()) },
});
const facet = defineFacet((host) => {
  const surfaces = serveSurfaces(host, () => ({ forget: () => undefined }), () => Promise.resolve(true), {});
  host.serve(Drawing, ({ session }, caller, _admitted, self) => {
    const mayEdit = mayLive(self, session, caller, "edit");
    return {
      draw: async ({ ref }, ctx) => {
        const told = await surfaces.operate({ session, id: ref, seen: 0, round: 1, edits: [insert(ref, plain, { "": "Total: 42" })] }, () => mayEdit.value, ctx, async () => { await within(); });
        return told.ok ? "saved" : `${told.code}: ${told.say}`;
      },
    };
  }, { admit: () => constant(allow({})) });
});

void it("keeps nothing of a change that had begun when the agent lost its role, and tells Exo why", async () => {
  const beside = await Promise.all(["sessions", "commands", "files", "harness", "providers"].map((name) => pluginFacet(builtInPlugin(name), "server", context)));
  const kind = await kindServer({ name: surfacesPlugin.name, root: import.meta.dirname, server: facet }, AgentKind, context, beside);
  try {
    const session = (await kind.things.makeWorkspace({ kind: SessionWorkspace.name, workspace: kind.pi, name: "Estimate", input: {}, by: { kind: "plugin", plugin: surfacesPlugin.name } }, context)) as string as SessionId;
    const draw = (ref: string) => kind.host.root(async (ctx) => (await ctx.get(Drawing, { session })).draw({ ref }, ctx), context, { principal: { kind: "worker", session } });
    const role = (given: "viewer" | "editor") => kind.role(session, session, { kind: "agent", session }, given);
    let begun = 0;
    within = async () => {
      begun += 1;
      await role("viewer");
    };
    assert.equal(await draw("total"), "denied: You do not have the right to do this on this surface. Nothing was changed.");
    assert.equal(begun, 1);
    within = () => Promise.resolve();
    await role("editor");
    assert.equal(await draw("total"), "saved", "the same change again: the first left nothing");
  } finally {
    await kind.close();
  }
});
