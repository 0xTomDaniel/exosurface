// A session deleted for good leaves nothing of its surface, on Pi Roam's own offline test server: its deletion, its store
// file, its restart. What is stored is read from that file, and what there is to store from the plugin's own source.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { person, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { TOOLS } from "../demo/estimate.ts";
import { StoreObject } from "../surface-store.ts";
import { FORGETTING } from "./beside/contract.ts";
import { insert, plain } from "./every-kind.ts";
import { comers, filled, gone, pressedSurface, removeSession, SENDING, setArchived } from "./removal.ts";
import { addDeletion, addStop, ownPlacesOf, refuseWords, storedRows } from "./stored.ts";
import { twoModels } from "./support/two-models.ts";
import { clientOf, newSurface, personAt, startServer, WITH_CALLER } from "./support.ts";

/** Folders with none of the plugin's own source. */
const NOT_SOURCE = ["test", "demo", "node_modules", "built"];
/** Tables that keep a person's own things and not a session's, so a deleted session leaves them alone: `places` says which place and Home a person has. */
const A_PERSONS_OWN = ["places"];
/** Every other table and document the plugin declares, in whatever folder. */
const DECLARED = readdirSync(new URL("../", import.meta.url), { withFileTypes: true })
  .filter((entry) => !NOT_SOURCE.includes(entry.name))
  .flatMap((entry) => entry.isDirectory() ? readdirSync(new URL(`../${entry.name}/`, import.meta.url), { recursive: true, encoding: "utf8" }).map((file) => `${entry.name}/${file}`) : [entry.name])
  .filter((file) => file.endsWith(".ts"))
  .flatMap((file) => [...readFileSync(new URL(`../${file}`, import.meta.url), "utf8").matchAll(/\.(?:table|document)\(\s*"([^"]+)"/g)].map(([, name = ""]) => name))
  .filter((name) => !A_PERSONS_OWN.includes(name))
  .sort();

void it("rule: a session with a row in every table is deleted while a person types in it: nothing of it is left, also after a restart, and an archived one keeps everything", async () => {
  const roam = await twoModels();
  try {
    const { server } = roam;
    /** Has Exo set what new surfaces start with, asked by the Pi's owner on that surface: a line stands there of it. */
    const sets = async (surface: ReturnType<typeof roam.surfaceAt>, asked: object) => {
      await clientOf(server, roam.tom, surface.session);
      (roam.answers["start"] ??= []).push({ run: `await tools.${TOOLS}__settings(${JSON.stringify({ do: "set_default", ...asked })});` });
      await surface.ask("set");
      await surface.ends("set");
      assert.equal((await surface.set()).length, 1);
    };
    // New surface takes the default.
    await sets(await roam.surfaceOn("start"), { model: "start" });
    // Two people: only a person's last New surface is on record.
    const [ann, bea] = [await personAt(server, "Ann"), await personAt(server, "Bea")];
    const [{ session: deleted }, { session: archived, place }] = [await pressedSurface(server, ann), await pressedSurface(server, bea)];
    await sets(roam.surfaceAt(deleted), { thinking: "low" });
    await sets(roam.surfaceAt(archived), { thinking: "off" });
    // From here on no Exo answers: what it does is written by hand below.
    await roam.offers();
    const { mine, typist } = await filled(server, ann, deleted);
    await filled(server, bea, archived);
    // Only a surface in Trash has this row, and what is in Trash cannot be written on.
    addDeletion(server.dataDir, { session: deleted, place: "", person: ann.person, stamp: 0, until: Date.now() + 1e9 });
    // And only one deleted after Exo had been at work there has this one.
    addStop(server.dataDir, deleted);
    const filledNow = ownPlacesOf(server.dataDir, deleted);
    assert.deepEqual(DECLARED.filter((name) => !filledNow.includes(name)), [], "every table and document holds something of the session");
    const kept = storedRows(server.dataDir, archived);
    assert.ok(kept.has("acts"));
    await setArchived(server, archived, place);

    let typed = 0;
    const typing = (async () => { for (;;) { await typist.type("on "); typed++; } })().catch((error: unknown) => error);
    while (typed < 3) await new Promise((done) => setTimeout(done, 5));
    await removeSession(server, deleted);
    assert.ok(await typing instanceof Error, "typing is refused");
    await gone(server, deleted, SENDING);
    await assert.rejects(mine.act({ do: "remove", ref: "line" }));
    mine.release();
    await roam.restart();
    await gone(roam.server, deleted);
    assert.deepEqual(storedRows(server.dataDir, archived), kept);
  } finally {
    await roam.close();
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

void it("rule: an empty line that someone only opened, to write or to read, leaves nothing of its text either", async () => {
  const server = await startServer();
  try {
    const [ann, things] = [await personAt(server, "Ann"), await thingsStore(server.host, context)];
    const vic = await person(server, { name: "Vic", in: [things.pi], role: "viewer" }, context);
    const surface = await newSurface(server, ann);
    const mine = await clientOf(server, ann, surface);
    assert.ok((await mine.act(insert("mine", plain, { "": "" }), insert("read", plain, { "": "" }))).ok);
    assert.equal(await (await mine.text("mine")).words(), "");
    assert.equal(await (await (await clientOf(server, vic, surface)).text("read")).words(), "");
    const texts = () => [...storedRows(server.dataDir, surface).keys()].filter((key) => key.startsWith("words-log"));
    assert.deepEqual(["mine", "read"].filter((ref) => !texts().some((key) => key.includes(`/${ref}/`))), [], "both texts are stored");
    await removeSession(server, surface);
    await gone(server, surface);
  } finally {
    await server.close(context);
  }
});

void it("rule: a session deleted after the disk refused a save is cleared once the disk takes writes again, with nobody on any surface", async () => {
  const server = await startServer();
  try {
    const ann = await personAt(server, "Ann");
    const surface = await newSurface(server, ann);
    const mine = await clientOf(server, ann, surface);
    assert.ok((await mine.act(insert("line", plain, { "": "private words" }))).ok);
    const typist = await (await mine.text("line")).typist();
    refuseWords(server.dataDir, true);
    await assert.rejects(typist.type("more "), /words refused/);
    await removeSession(server, surface);
    refuseWords(server.dataDir, false);
    await gone(server, surface);
  } finally {
    await server.close(context);
  }
});

void it("rule: while a session is deleted someone goes on opening its surface and Exo goes on writing to it and ending with words: each is refused from then on and no row is left, also after a restart", async () => {
  let server = await startServer();
  try {
    const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
    const surface = await newSurface(server, ann);
    assert.ok((await (await clientOf(server, ann, surface)).act(insert("line", plain, { "": "private words" }))).ok);
    const come = await comers(server, bob, surface);
    assert.deepEqual(await come(), { opened: "taken", wrote: "taken", ended: "taken" });
    const deletion = { isOver: false };
    const coming = (async () => { while (!deletion.isOver) await come(); })();
    try {
      await removeSession(server, surface);
      await gone(server, surface);
    } finally {
      deletion.isOver = true;
      await coming;
    }
    for (const [what, told] of Object.entries(await come())) assert.match(told, /^refused: .*no access to this surface$/, what);
    assert.deepEqual(ownPlacesOf(server.dataDir, surface), []);
    server = await server.restart(context);
    assert.deepEqual(ownPlacesOf(server.dataDir, surface), []);
  } finally {
    await server.close(context);
  }
});
