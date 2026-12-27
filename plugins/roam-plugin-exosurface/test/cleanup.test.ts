// A session deleted for good leaves nothing of its surface, on Pi Roam's own offline test server: its deletion, its store
// file, its restart. What is stored is read from that file, and what there is to store from the plugin's own source.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { StoreObject } from "../surface-store.ts";
import { FORGETTING } from "./beside/contract.ts";
import { insert, plain } from "./every-kind.ts";
import { filled, gone, removeSession, SENDING, setArchived } from "./removal.ts";
import { ownPlacesOf, storedRows } from "./stored.ts";
import { clientOf, newSurface, personAt, startServer, WITH_CALLER } from "./support.ts";

/** Every table and document the plugin declares. One that keeps a person's own things and not a session's would be left out here, by name and with its reason; there is none. */
const DECLARED = readdirSync(new URL("../", import.meta.url))
  .filter((file) => file.endsWith(".ts"))
  .flatMap((file) => [...readFileSync(new URL(`../${file}`, import.meta.url), "utf8").matchAll(/\.(?:table|document)\(\s*"([^"]+)"/g)].map(([, name = ""]) => name))
  .sort();

void it("rule: a session with a row in every table is deleted while a person types in it: nothing of it is left, also after a restart, and an archived one keeps everything", async () => {
  let server = await startServer();
  try {
    const ann = await personAt(server, "Ann");
    const [deleted, archived] = [await newSurface(server, ann), await newSurface(server, ann)];
    const { mine, typist } = await filled(server, ann, deleted);
    await filled(server, ann, archived);
    const filledNow = ownPlacesOf(server.dataDir, deleted);
    assert.deepEqual(DECLARED.filter((name) => !filledNow.includes(name)), [], "every table and document holds something of the session");
    const kept = storedRows(server.dataDir, archived);
    await setArchived(server, archived);

    let typed = 0;
    const typing = (async () => { for (;;) { await typist.type("on "); typed++; } })().catch((error: unknown) => error);
    while (typed < 3) await new Promise((done) => setTimeout(done, 5));
    await removeSession(server, deleted);
    assert.ok(await typing instanceof Error, "typing is refused");
    await gone(server, deleted, SENDING);
    await assert.rejects(mine.act({ do: "remove", ref: "line" }));
    mine.release();
    server = await server.restart(context);
    await gone(server, deleted);
    assert.deepEqual(storedRows(server.dataDir, archived), kept);
  } finally {
    await server.close(context);
  }
});

void it("rule: a removal that fails half way takes nothing, is run again by Pi Roam and ends with nothing left; once more it changes nothing, and another session keeps everything", async () => {
  const server = await startServer({ facets: WITH_CALLER });
  try {
    const ann = await personAt(server, "Ann");
    const [deleted, other] = [await newSurface(server, ann), await newSurface(server, ann)];
    for (const session of [deleted, other]) assert.ok((await (await clientOf(server, ann, session)).act(insert("line", plain, { "": "private words" }))).ok);
    const [before, kept] = [storedRows(server.dataDir, deleted), storedRows(server.dataDir, other)];
    process.env[FORGETTING] = "throws";
    await removeSession(server, deleted);
    for (let left = 200; process.env[FORGETTING] !== "threw"; left--) {
      assert.ok(left > 0, "the removal was tried");
      await new Promise((done) => setTimeout(done, 50));
    }
    assert.deepEqual(storedRows(server.dataDir, deleted), before);
    process.env[FORGETTING] = "";
    await gone(server, deleted);
    await server.host.root(async (ctx) => (await ctx.get(StoreObject, {})).forget({ session: deleted }, ctx), context);
    assert.deepEqual([ownPlacesOf(server.dataDir, deleted), storedRows(server.dataDir, other)], [[], kept]);
  } finally {
    process.env[FORGETTING] = "";
    await server.close(context);
  }
});
