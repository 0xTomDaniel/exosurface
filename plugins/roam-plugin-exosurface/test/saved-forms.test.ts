// shared-page#acceptance-safe-update: no saved form changes without a version and a step. What a step does to a whole surface is
// surface-update.test.ts's.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, type EpochMs, method, obj, type PersonId, type SessionId, str } from "@earendil-works/pi-roam/v1";
import { DispatchesV1 } from "../dispatch.ts";
import type { CauseId } from "../editor/exo-on-surface.ts";
import { surfacesPlugin } from "../plugin.ts";
import serverFacet from "../server.ts";
import { StoreObject } from "../surface-store.ts";
import { checkedForms, onHost } from "./saved-forms.ts";

void it("acceptance-safe-update: every table, document, thing value, job and session task the plugin saves has the form that is recorded for its version", async () => {
  const { problems } = await checkedForms();
  assert.deepEqual(problems, [], "a form this plugin saves is not as recorded: README.md, \"Before you publish\"");
});

void it("acceptance-safe-update: a table that grew on main opens from its version 1 in the plugin's own store, with its rows", async () => {
  // The plugin's store as it was when acts had version 1: only its name counts for Pi Roam.
  const Old = surfacesPlugin.local("surface-store", { version: 1, params: {}, members: { put: method(obj({ cause: str<CauseId>() })) } });
  const old = defineFacet((host) => {
    host.serve(Old, (_params, self) => {
      const rows = self.table(DispatchesV1);
      return {
        put: ({ cause }, ctx) => self.tx((tx) => {
          tx.put(rows, { session: "s" as SessionId, cause, kind: "press", operation: "o", person: "ann" as PersonId, name: "Ann", ref: "go", text: `Go ${cause}`, savedAt: 1 as EpochMs, place: 1, waiting: false });
          return Promise.resolve(null);
        }, ctx),
      };
    });
  });
  await onHost(old, async ({ host, world }) => {
    const rows = () => {
      const file = new DatabaseSync(world.path, { readOnly: true });
      try {
        return file.prepare(`SELECT * FROM "${Old.name}:${DispatchesV1.name}" ORDER BY cause`).all().map((row) => ({ ...row }));
      } finally {
        file.close();
      }
    };
    await host.root(async (ctx) => {
      const store = await ctx.get(Old, {});
      for (const cause of ["one", "two"]) await store.put({ cause }, ctx);
    }, context);
    const before = rows();
    assert.deepEqual(before.map(({ text }) => text), ["Go one", "Go two"]);
    await world.reload(surfacesPlugin.name, context, serverFacet);
    await host.root((ctx) => ctx.get(StoreObject, {}), context);
    const now = rows();
    // What the versions since added, as they give it to an act from before them. None of them has a step that writes the row, so Pi Roam keeps its version 1 on it.
    assert.deepEqual(now, before.map((row) => ({ ...row, begun: 0, changed: 0, endedAt: null, end: null, listed: 0, said: null, repeats: null, repeats$v: null, about: null, about$v: null, $v: 1 })));
  });
});
