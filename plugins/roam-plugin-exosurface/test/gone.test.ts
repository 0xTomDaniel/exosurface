// What the store tells live of the blocks that are gone: which line a joined one went to, and never their words.
import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { StoreObject } from "../surface-store.ts";
import { insert, plain } from "./every-kind.ts";
import { clientOf, newSurface, personAt, startServer } from "./support.ts";

void it("rule: a joined line is told with the line it went to, through a chain of joins and when that line is removed; a removed one with none, as is one whose row does not say; an undo ends it", async () => {
  let server = await startServer();
  try {
    const ann = await personAt(server, "Ann");
    const session = await newSurface(server, ann);
    const document = await clientOf(server, ann, session);
    const gone = () => server.host.root(async (ctx) => {
      const { items } = await (await ctx.get(StoreObject, {})).gone.of.page({ session }, 10, ctx);
      return items.map((row) => ({ ...row })).sort((a, b) => a.ref.localeCompare(b.ref));
    }, context);
    assert.ok((await document.act(...["a", "b", "c", "d"].map((ref) => insert(ref, plain, { "": `Line ${ref}` })))).ok);
    assert.deepEqual(await gone(), []);
    assert.ok((await document.operate("first", { do: "join", ref: "c", into: "b" })).ok);
    assert.ok((await document.operate("second", { do: "join", ref: "b", into: "a" })).ok);
    assert.ok((await document.act({ do: "remove", ref: "d" })).ok);
    const chain = [{ ref: "b", into: "a" }, { ref: "c", into: "b" }, { ref: "d", into: null }];
    assert.deepEqual(await gone(), chain);

    assert.ok((await document.operate("third", { do: "remove", ref: "a" })).ok);
    assert.deepEqual(await gone(), [{ ref: "a", into: null }, ...chain]);
    for (const operation of ["third", "second"]) assert.ok((await document.act({ do: "undo", operation })).ok);
    assert.deepEqual(await gone(), [{ ref: "c", into: "b" }, { ref: "d", into: null }]);

    // No edit leaves such a row, so it is made in the file.
    const file = new DatabaseSync(join(server.dataDir, "server", "store.sqlite"), { timeout: 10_000 });
    try {
      const { changes } = file.prepare(`UPDATE "exosurface.surfaces.surface-store:exosurface.surfaces.removed" SET body = json_remove(body, '$.into') WHERE session = ? AND ref = 'c'`).run(session);
      assert.equal(Number(changes), 1);
    } finally {
      file.close();
    }
    server = await server.restart(context);
    assert.deepEqual(await gone(), [{ ref: "c", into: null }, { ref: "d", into: null }]);
    assert.deepEqual(server.errors, []);
  } finally {
    await server.close(context);
  }
});
